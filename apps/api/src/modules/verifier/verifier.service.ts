import {
  LlmVerdictSchema,
  type LlmVerdict,
  type SubmissionEnvelope,
  type VerifierDriveOption,
  type VerifierSubmissionStatus,
  type VerifierVerdict,
} from "@repo/shared";
import { ApiError } from "../../utils/api-response.js";
import { CatalogError, loadCatalog, sha256 } from "./verifier.catalog.js";
import { fillTemplate, inputBuilderFor, summarise, type PastRecord } from "./verifier.inputs.js";
import type { VerifierStore } from "./verifier.store.js";

/**
 * The mini-app verifier.
 *
 *   submissions/<template>/<userId>/<participationId>/<seq>.json   what was sent
 *   verdicts/<template>/<userId>/<participationId>/<seq>.json      what the LLM decided
 *   errors/<template>/<userId>/<participationId>/<seq>.json        failed attempts, for retries
 *
 * The user id comes from the login token, never from the request, so a user
 * can only write and read under their own folder.
 */

export type JudgePart = { type: "text"; text: string } | { type: "image"; jpeg: Buffer };
export type Judge = (args: { system: string; user: JudgePart[] }) => Promise<{ value: unknown; model: string }>;
export type ImageFetcher = (url: string) => Promise<Buffer | null>;

export interface VerifierDeps {
  store: VerifierStore;
  judge: Judge;
  fetchImage?: ImageFetcher;
  now?: () => Date;
  /** Give up and record UNCERTAIN after this many failed attempts. */
  maxAttempts?: number;
  /** A submission still unchecked after this long is retried when someone asks for it. */
  retryAfterMs?: number;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const pad = (n: number) => String(n).padStart(6, "0");

type Stored = { envelope: SubmissionEnvelope; payloadSha256: string; submittedAt: string; userId: string };

export function createVerifier(deps: VerifierDeps) {
  const { store, judge } = deps;
  const now = deps.now ?? (() => new Date());
  const maxAttempts = deps.maxAttempts ?? 3;
  const retryAfterMs = deps.retryAfterMs ?? 2 * 60 * 1000;

  const inFlight = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  function assertId(value: string, what: string) {
    if (!ID.test(value)) throw new ApiError(400, `${what} may use letters, digits, - and _ only.`);
  }

  function paths(template: string, userId: string, participationId: string, seqNum: number) {
    const base = `${template}/${userId}/${participationId}`;
    return {
      folder: `submissions/${base}/`,
      submission: `submissions/${base}/${pad(seqNum)}.json`,
      verdict: `verdicts/${base}/${pad(seqNum)}.json`,
      error: `errors/${base}/${pad(seqNum)}.json`,
    };
  }

  async function catalogOrThrow(template: string, version: string) {
    try {
      return await loadCatalog(store, template, version);
    } catch (err) {
      if (err instanceof CatalogError) throw new ApiError(err.status, err.message);
      throw err;
    }
  }

  async function readJson<T>(key: string): Promise<T | null> {
    const text = await store.getText(key);
    return text === null ? null : (JSON.parse(text) as T);
  }

  async function options(template: string, version: string): Promise<VerifierDriveOption[]> {
    assertId(template, "template");
    assertId(version, "version");
    const catalog = await catalogOrThrow(template, version);
    return [...catalog.drives.values()].map((d) => d.option);
  }

  async function statusOf(p: ReturnType<typeof paths>, stored: Stored): Promise<VerifierSubmissionStatus> {
    const verdict = await readJson<VerifierVerdict>(p.verdict);
    return verdict
      ? { status: "checked", submittedAt: stored.submittedAt, verdict }
      : { status: "checking", submittedAt: stored.submittedAt };
  }

  /**
   * Stores a submission once and starts its check in the background.
   * Same (participationId, seqNum) with the same data: the first result again.
   * Same (participationId, seqNum) with different data: 409.
   */
  async function submit(userId: string, template: string, version: string, envelope: SubmissionEnvelope) {
    assertId(template, "template");
    assertId(version, "version");
    assertId(userId, "user");
    if (envelope.meta.activityVersion !== version) {
      throw new ApiError(400, `This submission is for version ${envelope.meta.activityVersion}, not ${version}.`);
    }
    const catalog = await catalogOrThrow(template, version);
    if (!catalog.drives.has(envelope.meta.drive)) {
      throw new ApiError(400, `Unknown drive "${envelope.meta.drive}" for ${template} ${version}.`);
    }

    const p = paths(template, userId, envelope.meta.participationId, envelope.meta.seqNum);
    const payloadSha256 = sha256(JSON.stringify({ meta: envelope.meta, data: envelope.data }));
    const record: Stored = { envelope, payloadSha256, submittedAt: now().toISOString(), userId };

    const created = await store.putIfAbsent(p.submission, JSON.stringify(record));
    if (!created) {
      const existing = await readJson<Stored>(p.submission);
      if (!existing || existing.payloadSha256 !== payloadSha256) {
        throw new ApiError(409, `Submission ${envelope.meta.seqNum} was already sent with different details.`);
      }
      return { created: false, ...(await statusOf(p, existing)) };
    }
    enqueue(template, version, userId, envelope.meta.participationId, envelope.meta.seqNum);
    return { created: true, status: "checking" as const, submittedAt: record.submittedAt };
  }

  async function status(userId: string, template: string, version: string, participationId: string, seqNum: number) {
    assertId(template, "template");
    assertId(version, "version");
    assertId(participationId, "participationId");
    if (!Number.isInteger(seqNum) || seqNum < 1) throw new ApiError(400, "seqNum must be a whole number from 1.");
    const p = paths(template, userId, participationId, seqNum);
    const stored = await readJson<Stored>(p.submission);
    if (!stored) throw new ApiError(404, "No such submission.");
    const result = await statusOf(p, stored);
    // A check lost to a restart, or one that failed and is due a retry, is
    // started again the next time anyone asks.
    if (result.status === "checking" && now().getTime() - Date.parse(stored.submittedAt) > retryAfterMs) {
      enqueue(template, version, userId, participationId, seqNum);
    }
    return result;
  }

  /** One check at a time: the model call is the slow part and the box is small. */
  function enqueue(template: string, version: string, userId: string, participationId: string, seqNum: number) {
    const key = paths(template, userId, participationId, seqNum).submission;
    if (inFlight.has(key)) return queue;
    inFlight.add(key);
    queue = queue
      .then(() => check(template, version, userId, participationId, seqNum))
      .catch((err) => console.error("[verifier] check failed:", key, (err as Error).message))
      .finally(() => inFlight.delete(key));
    return queue;
  }

  async function history(p: ReturnType<typeof paths>, upTo: number, rounds: number): Promise<PastRecord[]> {
    const earlier = (await store.list(p.folder))
      .map((k) => ({ k, seq: Number(k.slice(p.folder.length, -5)) }))
      .filter((x) => Number.isInteger(x.seq) && x.seq < upTo)
      .sort((a, b) => b.seq - a.seq);
    const out: PastRecord[] = [];
    for (const { k, seq } of earlier) {
      if (out.length >= rounds) break;
      const verdict = await readJson<VerifierVerdict>(k.replace(/^submissions\//, "verdicts/"));
      if (verdict?.result !== "PASS") continue;
      const stored = await readJson<Stored>(k);
      if (!stored) continue;
      out.push({
        key: k,
        seqNum: seq,
        submittedAt: stored.submittedAt,
        drive: stored.envelope.meta.drive,
        summary: summarise(stored.envelope),
        reasons: verdict.reasons,
      });
    }
    return out.reverse(); // oldest first
  }

  async function check(template: string, version: string, userId: string, participationId: string, seqNum: number) {
    const p = paths(template, userId, participationId, seqNum);
    if (await store.getText(p.verdict)) return; // already decided
    const stored = await readJson<Stored>(p.submission);
    if (!stored) return;

    const catalog = await loadCatalog(store, template, version);
    const drive = catalog.drives.get(stored.envelope.meta.drive);
    const build = inputBuilderFor(template, version);
    if (!drive || !build) {
      await decide(p, uncertain(`No prompt or input builder for ${template} ${version} ${stored.envelope.meta.drive}.`), "none", "", []);
      return;
    }

    const past = await history(p, seqNum, catalog.index.historyRounds ?? 3);
    const inputs = build({ envelope: stored.envelope, driveLabel: drive.option.label.en, history: past });
    const userText = fillTemplate(drive.text, inputs.vars);
    const promptSha256 = sha256(`${catalog.system}\n---\n${drive.text}`);

    const parts: JudgePart[] = [{ type: "text", text: userText }];
    if (deps.fetchImage) {
      for (const url of inputs.imageUrls) {
        const jpeg = await deps.fetchImage(url).catch(() => null);
        if (jpeg) parts.push({ type: "image", jpeg });
      }
    }

    try {
      let answer: LlmVerdict | null = null;
      let model = "";
      let raw = "";
      // One retry when the answer does not have the agreed shape.
      for (let attempt = 0; attempt < 2 && !answer; attempt++) {
        const out = await judge({ system: catalog.system, user: parts });
        model = out.model;
        raw = JSON.stringify(out.value);
        const parsed = LlmVerdictSchema.safeParse(out.value);
        if (parsed.success) answer = parsed.data;
      }
      await decide(p, answer ?? uncertain("The model's answer could not be read, so a person should look at this."),
        model, raw, past.map((h) => h.key), promptSha256);
    } catch (err) {
      // Provider down or timing out: count it and leave the submission for a
      // retry, then give up and hand it to a person.
      const prev = (await readJson<{ attempts: number }>(p.error))?.attempts ?? 0;
      const attempts = prev + 1;
      await store.put(p.error, JSON.stringify({ attempts, lastError: (err as Error).message.slice(0, 300), at: now().toISOString() }));
      if (attempts >= maxAttempts) {
        await decide(p, uncertain(`The checker could not reach the model after ${attempts} tries.`), "none", "", [], promptSha256);
      }
    }
  }

  function uncertain(reason: string): LlmVerdict {
    return { result: "UNCERTAIN", score: 0, reasons: [reason] };
  }

  async function decide(p: ReturnType<typeof paths>, v: LlmVerdict, model: string, raw: string, historyKeys: string[], promptSha256 = "") {
    const verdict: VerifierVerdict = {
      ...v,
      model,
      promptSha256,
      historyKeys,
      rawOutputSha256: raw ? sha256(raw) : "",
      checkedAt: now().toISOString(),
    };
    // putIfAbsent: a verdict, once written, is final.
    await store.putIfAbsent(p.verdict, JSON.stringify(verdict));
  }

  return { options, submit, status, /** for tests: wait until queued checks finish */ idle: () => queue };
}

export type Verifier = ReturnType<typeof createVerifier>;
