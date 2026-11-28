import {
  LlmVerdictSchema,
  type EventOption,
  type LlmVerdict,
  type SaveEventDto,
  type SubmissionEnvelope,
  type VerifierEvent,
  type VerifierSubmissionStatus,
  type VerifierVerdict,
  type WorkerResultDto,
  type CheckResultDto,
  ML_CONTRACT_VERSION,
  RECITATION_STANZAS,
} from "@repo/shared";
import { randomUUID } from "crypto";
import { ApiError } from "../../utils/api-response.js";
import { CatalogError, loadCatalog, sha256 } from "./verifier.catalog.js";
import { NoopVerifierIndex, type IndexRow, type VerifierIndex } from "./verifier.index.js";
import { fillTemplate, inputBuilderFor, summarise, type PastRecord } from "./verifier.inputs.js";
import { describeMatches, photoHash, recordAndMatch, recordAndMatchSound } from "./verifier.similarity.js";
import type { VerifierStore } from "./verifier.store.js";

/**
 * The mini-app verifier. Keys are relative to the verifier's R2 folder:
 *
 *   prompts/<template>/<version>/...                                one master prompt per version
 *   events/<template>/<version>/<eventId>/draft.json                organiser's options, editable
 *   events/<template>/<version>/<eventId>/published.json            locked copy submissions use
 *   submissions/<template>/<userId>/<participationId>/<seq>.json    what was sent
 *   verdicts/<template>/<userId>/<participationId>/<seq>.json       what the LLM decided
 *   errors/<template>/<userId>/<participationId>/<seq>.json         failed attempts, for retries
 *
 * The user id comes from the login, never from the request body, so a user can
 * only write and read under their own folder.
 */

export type JudgePart = { type: "text"; text: string } | { type: "image"; jpeg: Buffer };
export type Judge = (args: { system: string; user: JudgePart[] }) => Promise<{ value: unknown; model: string }>;
export type ImageLoader = (url: string) => Promise<Buffer | null>;

export interface VerifierDeps {
  store: VerifierStore;
  judge: Judge;
  index?: VerifierIndex;
  loadImage?: ImageLoader;
  now?: () => Date;
  /** Give up and record UNCERTAIN after this many failed attempts. */
  maxAttempts?: number;
  /** A submission still unchecked after this long is retried when someone asks for it. */
  retryAfterMs?: number;
  /**
   * Recitation options: the R2 key of the video a submission names (data.videoUrl),
   * or null when it is not one of this user's own uploads; and a link the Hetzner
   * worker can download it from. Without these, recitation options are UNCERTAIN.
   */
  videoKeyOf?: (videoUrl: string, userId: string) => string | null;
  clipUrl?: (key: string) => Promise<string>;
  /** How long a worker may hold a recitation job before another may take it. */
  claimTimeoutMs?: number;
  /**
   * "Seen before?" (verifier.similarity.ts): on unless set to false. A photo or
   * video already sent in another submission turns a PASS into UNCERTAIN.
   */
  similarity?: boolean;
  /** A stored video's fingerprint (videoPrint), or null when it cannot be read. */
  videoPrintOf?: (key: string) => Promise<string | null>;
}

/** A recitation job as stored for the Hetzner worker. */
type ExternalJob = {
  template: string; version: string; userId: string; eventId: string; participationId: string; seqNum: number;
  videoKey: string; promptSha256: string; optionSha256: string; queuedAt: string;
  /** "Seen before?" sentence, found when the job was queued. */
  seenBefore?: string | null;
};

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A failed recital with fewer than this share of stanzas even possibly heard is treated as "no recitation in it". */
export const NOTHING_HEARD_SHARE = 0.1;
/** Recital thresholds (contract v1: ours, applied to the worker's metrics). PASS needs this share heard and in order. */
export const RECITAL_PASS_COVERAGE = 0.7;
/** FAIL below this share heard; anything between is UNCERTAIN. */
export const RECITAL_FAIL_COVERAGE = 0.4;
/** Contract v1 job id of a recital: <job id>:ml.recitation. */
const RECITAL_STAGE = "ml.recitation";
/** The recital worker's model, as named in the CheckRequest. */
const RECITAL_MODEL = { id: "paani-mms-fa-int8", version: "1" };
/** A recital result is promised within a day. */
const RECITAL_DEADLINE_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(6, "0");

type Stored = { envelope: SubmissionEnvelope; payloadSha256: string; submittedAt: string; userId: string; template: string; version: string };

export function createVerifier(deps: VerifierDeps) {
  const { store, judge } = deps;
  const index = deps.index ?? new NoopVerifierIndex();
  const now = deps.now ?? (() => new Date());
  const maxAttempts = deps.maxAttempts ?? 3;
  const retryAfterMs = deps.retryAfterMs ?? 2 * 60 * 1000;
  const claimTimeoutMs = deps.claimTimeoutMs ?? 30 * 60 * 1000;
  const similarity = deps.similarity ?? true;

  const inFlight = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  function assertId(value: string, what: string) {
    if (!ID.test(value)) throw new ApiError(400, `${what} may use letters, digits, - and _ only.`);
  }

  // Per event: the same participation id and seqNum may be used again in another event.
  function paths(template: string, userId: string, eventId: string, participationId: string, seqNum: number) {
    const base = `${template}/${userId}/${eventId}/${participationId}`;
    return {
      folder: `submissions/${base}/`,
      submission: `submissions/${base}/${pad(seqNum)}.json`,
      verdict: `verdicts/${base}/${pad(seqNum)}.json`,
      error: `errors/${base}/${pad(seqNum)}.json`,
    };
  }

  const eventKeys = (template: string, version: string, eventId: string) => ({
    draft: `events/${template}/${version}/${eventId}/draft.json`,
    published: `events/${template}/${version}/${eventId}/published.json`,
  });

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

  /** Index writes never fail a submission: R2 is the record, the index can be rebuilt. */
  async function indexBestEffort(row: IndexRow) {
    try {
      await index.upsert(row);
    } catch (err) {
      console.warn("[verifier] index write failed (R2 is unaffected):", (err as Error).message);
    }
  }

  // ---------------------------------------------------------------- events (organiser)

  /** Saves or replaces an event's draft options. Refused once the event is published. */
  async function saveEvent(template: string, version: string, eventId: string, dto: SaveEventDto): Promise<VerifierEvent> {
    [template, version, eventId].forEach((v, i) => assertId(v, ["template", "version", "eventId"][i]!));
    await catalogOrThrow(template, version); // only versions with a published prompt
    const ids = dto.options.map((o) => o.id);
    if (new Set(ids).size !== ids.length) throw new ApiError(400, "Each option needs its own id.");
    const k = eventKeys(template, version, eventId);
    if (await store.getText(k.published)) throw new ApiError(409, "This event is published; its options can no longer change.");
    const event: VerifierEvent = { eventId, template, version, options: dto.options, savedAt: now().toISOString() };
    await store.put(k.draft, JSON.stringify(event));
    return event;
  }

  /** Locks the draft. From now on every submission in the event is judged against these exact options. */
  async function publishEvent(template: string, version: string, eventId: string): Promise<VerifierEvent> {
    [template, version, eventId].forEach((v, i) => assertId(v, ["template", "version", "eventId"][i]!));
    const k = eventKeys(template, version, eventId);
    const draft = await readJson<VerifierEvent>(k.draft);
    if (!draft) throw new ApiError(404, "Save the event's options before publishing it.");
    const published: VerifierEvent = {
      ...draft,
      publishedAt: now().toISOString(),
      optionsSha256: sha256(JSON.stringify(draft.options)),
    };
    if (!(await store.putIfAbsent(k.published, JSON.stringify(published)))) {
      throw new ApiError(409, "This event is already published.");
    }
    return published;
  }

  async function getEvent(template: string, version: string, eventId: string): Promise<VerifierEvent> {
    [template, version, eventId].forEach((v, i) => assertId(v, ["template", "version", "eventId"][i]!));
    const k = eventKeys(template, version, eventId);
    const ev = (await readJson<VerifierEvent>(k.published)) ?? (await readJson<VerifierEvent>(k.draft));
    if (!ev) throw new ApiError(404, "No such event.");
    return ev;
  }

  /** Every event of this activity version, newest first: published ones, plus drafts when asked. */
  async function listEvents(template: string, version: string, withDrafts = false) {
    [template, version].forEach((v, i) => assertId(v, ["template", "version"][i]!));
    const base = `events/${template}/${version}/`;
    const keys = await store.list(base);
    const ids = [...new Set(keys.map((key) => key.slice(base.length).split("/")[0]!).filter(Boolean))];
    const out = [];
    for (const id of ids) {
      const has = (f: string) => keys.includes(`${base}${id}/${f}`);
      if (!has("published.json") && !(withDrafts && has("draft.json"))) continue;
      const ev = await readJson<VerifierEvent>(`${base}${id}/${has("published.json") ? "published" : "draft"}.json`);
      if (ev) out.push({ eventId: id, publishedAt: ev.publishedAt ?? null, savedAt: ev.savedAt,
                         options: ev.options.map((o) => ({ id: o.id, label: o.label })) });
    }
    return out.sort((a, b) => (b.publishedAt ?? b.savedAt).localeCompare(a.publishedAt ?? a.savedAt));
  }

  /** The options a participant may choose: only from a published event. */
  async function options(template: string, version: string, eventId: string): Promise<EventOption[]> {
    const ev = await getEvent(template, version, eventId);
    if (!ev.publishedAt) throw new ApiError(409, "This event is not published yet.");
    return ev.options;
  }

  // ---------------------------------------------------------------- submissions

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
    await catalogOrThrow(template, version);
    const opts = await options(template, version, envelope.meta.eventId);
    if (!opts.some((o) => o.id === envelope.meta.optionId)) {
      throw new ApiError(400, `Option "${envelope.meta.optionId}" is not offered in event ${envelope.meta.eventId}.`);
    }

    const p = paths(template, userId, envelope.meta.eventId, envelope.meta.participationId, envelope.meta.seqNum);
    const payloadSha256 = sha256(JSON.stringify({ meta: envelope.meta, data: envelope.data }));
    const record: Stored = { envelope, payloadSha256, submittedAt: now().toISOString(), userId, template, version };

    const created = await store.putIfAbsent(p.submission, JSON.stringify(record));
    if (!created) {
      const existing = await readJson<Stored>(p.submission);
      if (!existing || existing.payloadSha256 !== payloadSha256) {
        throw new ApiError(409, `Submission ${envelope.meta.seqNum} was already sent with different details.`);
      }
      return { created: false, ...(await statusOf(p, existing)) };
    }
    await indexBestEffort({
      key: p.submission, template, version, userId,
      participationId: envelope.meta.participationId, seqNum: envelope.meta.seqNum,
      eventId: envelope.meta.eventId, optionId: envelope.meta.optionId,
      status: "checking", submittedAt: record.submittedAt,
    });
    enqueue(template, version, userId, envelope.meta.eventId, envelope.meta.participationId, envelope.meta.seqNum);
    return { created: true, status: "checking" as const, submittedAt: record.submittedAt };
  }

  async function status(userId: string, template: string, version: string, eventId: string, participationId: string, seqNum: number) {
    assertId(template, "template");
    assertId(version, "version");
    assertId(eventId, "eventId");
    assertId(participationId, "participationId");
    if (!Number.isInteger(seqNum) || seqNum < 1) throw new ApiError(400, "seqNum must be a whole number from 1.");
    const p = paths(template, userId, eventId, participationId, seqNum);
    const stored = await readJson<Stored>(p.submission);
    if (!stored) throw new ApiError(404, "No such submission.");
    const result = await statusOf(p, stored);
    // A check lost to a restart, or one that failed and is due a retry, is
    // started again the next time anyone asks.
    if (result.status === "checking" && now().getTime() - Date.parse(stored.submittedAt) > retryAfterMs) {
      enqueue(template, version, userId, eventId, participationId, seqNum);
    }
    return result;
  }

  /** One check at a time: the model call is the slow part and the box is small. */
  function enqueue(template: string, version: string, userId: string, eventId: string, participationId: string, seqNum: number) {
    const key = paths(template, userId, eventId, participationId, seqNum).submission;
    if (inFlight.has(key)) return queue;
    inFlight.add(key);
    queue = queue
      .then(() => check(template, version, userId, eventId, participationId, seqNum))
      .catch((err) => console.error("[verifier] check failed:", key, (err as Error).message))
      .finally(() => inFlight.delete(key));
    return queue;
  }

  /** The last passed rounds of this participation in the same event and version. */
  async function history(p: ReturnType<typeof paths>, upTo: number, rounds: number,
    scope: { eventId: string; activityVersion: string }): Promise<PastRecord[]> {
    const earlier = (await store.list(p.folder))
      .map((k) => ({ k, seq: Number(k.slice(p.folder.length, -5)) }))
      .filter((x) => Number.isInteger(x.seq) && x.seq < upTo)
      .sort((a, b) => b.seq - a.seq);
    const out: PastRecord[] = [];
    for (const { k, seq } of earlier) {
      if (out.length >= rounds) break;
      const stored = await readJson<Stored>(k);
      const m = stored?.envelope.meta;
      if (!stored || m!.eventId !== scope.eventId || m!.activityVersion !== scope.activityVersion) continue;
      const verdict = await readJson<VerifierVerdict>(k.replace(/^submissions\//, "verdicts/"));
      if (verdict?.result !== "PASS") continue;
      out.push({ key: k, seqNum: seq, submittedAt: stored.submittedAt, summary: summarise(stored.envelope), reasons: verdict.reasons, count: verdict.count });
    }
    return out.reverse(); // oldest first
  }

  async function check(template: string, version: string, userId: string, eventId: string, participationId: string, seqNum: number) {
    const p = paths(template, userId, eventId, participationId, seqNum);
    if (await store.getText(p.verdict)) return; // already decided
    const stored = await readJson<Stored>(p.submission);
    if (!stored) return;
    const { meta } = stored.envelope;

    const catalog = await loadCatalog(store, template, version);
    const ev = await readJson<VerifierEvent>(eventKeys(template, version, meta.eventId).published);
    const option = ev?.options.find((o) => o.id === meta.optionId);
    const build = inputBuilderFor(template, version);
    const optionSha256 = option ? sha256(JSON.stringify(option)) : "";
    if (!option || !build) {
      await decide(p, stored, uncertain(`No published option or input builder for ${template} ${version} ${meta.optionId}.`),
        "none", "", [], catalog.promptSha256, optionSha256);
      return;
    }

    if (option.check === "recitation") {
      await queueRecitation(p, stored, catalog.promptSha256, optionSha256);
      return;
    }

    await judgeWithLlm(p, stored, option, catalog, optionSha256);
  }

  /**
   * The vision-model check of one submission against one option. A rerouted
   * submission (a "recitation" video with no sound, see finishRecitation) passes
   * a note that leads the reasons, and gets no retry: it is decided now.
   */
  async function judgeWithLlm(p: ReturnType<typeof paths>, stored: Stored, option: EventOption,
    catalog: Awaited<ReturnType<typeof loadCatalog>>, optionSha256: string, reroute?: { note: string }) {
    const { meta } = stored.envelope;
    const build = inputBuilderFor(stored.template, stored.version)!;
    const past = await history(p, meta.seqNum, catalog.index.historyRounds ?? 3, meta);
    const inputs = build({ envelope: stored.envelope, option, history: past });
    const parts: JudgePart[] = [{ type: "text", text: fillTemplate(catalog.master, inputs.vars) }];
    const prints: string[] = [];
    if (deps.loadImage) {
      for (const url of inputs.imageUrls) {
        const jpeg = await deps.loadImage(url).catch(() => null);
        if (!jpeg) continue;
        parts.push({ type: "image", jpeg });
        const h = similarity ? photoHash(jpeg) : null;
        if (h) prints.push(h);
      }
    }
    // A video's frames come in as photos; the file itself is matched exactly too.
    const { videoUrl } = stored.envelope.data;
    const videoKey = typeof videoUrl === "string" && deps.videoKeyOf ? deps.videoKeyOf(videoUrl, stored.userId) : null;
    const videoPrint = similarity && videoKey && deps.videoPrintOf ? await deps.videoPrintOf(videoKey).catch(() => null) : null;
    const seenBefore = await seenBeforeOf(stored, [
      ...prints.map((print) => ({ kind: "photo" as const, print })),
      ...(videoPrint ? [{ kind: "video" as const, print: videoPrint }] : []),
    ]);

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
      let v = answer ?? uncertain("The model's answer could not be read, so a person should look at this.");
      if (reroute) v = { ...v, reasons: [reroute.note, ...v.reasons].slice(0, 5) };
      await decide(p, stored, v,
        model, raw, past.map((h) => h.key), catalog.promptSha256, optionSha256, seenBefore);
    } catch (err) {
      if (reroute) {
        await decide(p, stored, uncertain(`${reroute.note} The model could not be reached, so a person should look at it.`),
          "none", "", [], catalog.promptSha256, optionSha256, seenBefore);
        return;
      }
      // Provider down or timing out: count it and leave the submission for a
      // retry, then give up and hand it to a person.
      const prev = (await readJson<{ attempts: number }>(p.error))?.attempts ?? 0;
      const attempts = prev + 1;
      await store.put(p.error, JSON.stringify({ attempts, lastError: (err as Error).message.slice(0, 300), at: now().toISOString() }));
      if (attempts >= maxAttempts) {
        await decide(p, stored, uncertain(`The checker could not reach the model after ${attempts} tries.`),
          "none", "", [], catalog.promptSha256, optionSha256, seenBefore);
      }
    }
  }

  /**
   * Contract v1 POST /v1/checks: one photo or video-frames check, run now and not stored.
   * The option comes in the request (task.option), so no event lookup; the images are
   * fetched from the signed URLs. Returns the LLM verdict and what it ran on.
   */
  async function checkOnce(template: string, version: string,
    req: { option: EventOption; imageUrls: string[]; media?: string; notes?: string }) {
    const catalog = await catalogOrThrow(template, version);
    const build = inputBuilderFor(template, version);
    if (!build) throw new ApiError(404, `No input builder for ${template} ${version}.`);
    const envelope = {
      meta: { eventId: "check", activityVersion: version, participationId: "check", seqNum: 1, optionId: req.option.id },
      data: { photoUrls: req.imageUrls.slice(0, 3), ...(req.media ? { media: req.media } : {}), ...(req.notes ? { notes: req.notes } : {}) },
    };
    const inputs = build({ envelope, option: req.option, history: [] });
    const parts: JudgePart[] = [{ type: "text", text: fillTemplate(catalog.master, inputs.vars) }];
    let unreadable = 0;
    for (const url of inputs.imageUrls) {
      const jpeg = deps.loadImage ? await deps.loadImage(url).catch(() => null) : null;
      if (jpeg) parts.push({ type: "image", jpeg }); else unreadable++;
    }
    if (parts.length === 1) return { unreadable, verdict: null, model: "", raw: "" };
    let answer: LlmVerdict | null = null;
    let model = "";
    let raw = "";
    for (let attempt = 0; attempt < 2 && !answer; attempt++) {
      const out = await judge({ system: catalog.system, user: parts });
      model = out.model;
      raw = JSON.stringify(out.value);
      const parsed = LlmVerdictSchema.safeParse(out.value);
      if (parsed.success) answer = parsed.data;
    }
    return { unreadable, verdict: answer ?? uncertain("The model's answer could not be read, so a person should look at this."), model, raw };
  }

  // ---------------------------------------------------------------- recitation (checked on Hetzner)
  //
  //   external/recitation/jobs/<jobId>.json            the job: which submission, which video
  //   external/recitation/queue/<submitted>-<jobId>    waiting for the worker; removed once decided
  //   external/recitation/leases/<jobId>/<n>.json      the worker's n-th claim, written once
  //   external/recitation/released/<jobId>/<n>.json    claim n gave up (retry), no need to wait
  //   external/recitation/heartbeats/<jobId>/<n>.json  claim n's last heartbeat (contract v1), overwritten
  //   external/recitation/results/<jobId>/<n>.json     hash of claim n's v1 result, written once (idempotency)

  const X = "external/recitation/";
  const jobIdOf = (submissionKey: string) => sha256(submissionKey).slice(0, 24);
  const compact = (iso: string) => iso.replace(/[-:.TZ]/g, "").slice(0, 17);

  async function queueRecitation(p: ReturnType<typeof paths>, stored: Stored, promptSha256: string, optionSha256: string) {
    const { meta, data } = stored.envelope;
    const videoKey = typeof data.videoUrl === "string" && deps.videoKeyOf ? deps.videoKeyOf(data.videoUrl, stored.userId) : null;
    if (!videoKey || !deps.clipUrl) {
      await decide(p, stored, uncertain("No recitation video was kept with this submission, so it cannot be checked."),
        "none", "", [], promptSha256, optionSha256);
      return;
    }
    const id = jobIdOf(p.submission);
    if (await store.getText(`${X}jobs/${id}.json`)) return; // already queued
    const print = similarity && deps.videoPrintOf ? await deps.videoPrintOf(videoKey).catch(() => null) : null;
    const job: ExternalJob = {
      template: stored.template, version: stored.version, userId: stored.userId, eventId: meta.eventId,
      participationId: meta.participationId, seqNum: meta.seqNum, videoKey, promptSha256, optionSha256,
      queuedAt: now().toISOString(),
      seenBefore: await seenBeforeOf(stored, print ? [{ kind: "video", print }] : []),
    };
    if (await store.putIfAbsent(`${X}jobs/${id}.json`, JSON.stringify(job))) {
      await store.put(`${X}queue/${compact(stored.submittedAt)}-${id}.json`, JSON.stringify({ id }));
    }
  }

  async function leasesOf(id: string) {
    const n = (await store.list(`${X}leases/${id}/`)).length;
    if (n === 0) return { n, live: false };
    if (await store.getText(`${X}released/${id}/${n}.json`)) return { n, live: false };
    const lease = await readJson<{ claimedAt: string; token?: string }>(`${X}leases/${id}/${n}.json`);
    const beat = await readJson<{ at: string }>(`${X}heartbeats/${id}/${n}.json`);
    const last = Math.max(lease ? Date.parse(lease.claimedAt) : 0, beat ? Date.parse(beat.at) : 0);
    return { n, live: !!lease && now().getTime() - last < claimTimeoutMs, token: lease?.token, last };
  }

  async function jobContext(id: string) {
    const job = /^[0-9a-f]{24}$/.test(id) ? await readJson<ExternalJob>(`${X}jobs/${id}.json`) : null;
    if (!job) throw new ApiError(404, "No such recitation job.");
    const p = paths(job.template, job.userId, job.eventId, job.participationId, job.seqNum);
    const stored = await readJson<Stored>(p.submission);
    if (!stored) throw new ApiError(404, "The submission for this job is missing.");
    return { job, p, stored };
  }

  async function dropFromQueue(id: string) {
    for (const k of await store.list(`${X}queue/`)) if (k.endsWith(`-${id}.json`)) await store.delete?.(k);
  }

  /** The Hetzner worker asks for the next recitation to check: oldest first, one claim per try. */
  async function claimRecitation(): Promise<{ id: string; tries: number; mode: "full"; clips: { stanza: string; url: string }[]; leaseToken: string } | null> {
    for (const qkey of await store.list(`${X}queue/`)) {
      const id = qkey.slice(qkey.lastIndexOf("-") + 1, -".json".length);
      const ctx = await jobContext(id).catch(() => null);
      if (!ctx || (await store.getText(ctx.p.verdict))) {
        await store.delete?.(qkey);
        continue;
      }
      const { n, live } = await leasesOf(id);
      if (live) continue;
      if (n >= maxAttempts) {
        await decide(ctx.p, ctx.stored, uncertain(`The recitation checker gave up after ${n} tries; a person should listen.`),
          "none", "", [], ctx.job.promptSha256, ctx.job.optionSha256, ctx.job.seenBefore);
        await store.delete?.(qkey);
        continue;
      }
      const leaseToken = randomUUID();
      if (!(await store.putIfAbsent(`${X}leases/${id}/${n + 1}.json`, JSON.stringify({ claimedAt: now().toISOString(), token: leaseToken })))) continue;
      return { id, tries: n + 1, mode: "full", clips: [{ stanza: "*", url: await deps.clipUrl!(ctx.job.videoKey) }], leaseToken };
    }
    return null;
  }

  /** The worker's answer becomes the submission's verdict, in the same shape as an LLM verdict. */
  async function finishRecitation(id: string, data: WorkerResultDto,
    v1?: { raw: string; model: string; permanent?: boolean }): Promise<{ status: string }> {
    const { job, p, stored } = await jobContext(id);
    const { n, live } = await leasesOf(id);
    if ((await store.getText(p.verdict)) || n === 0 || !live) throw new ApiError(409, "This job is not being checked any more.");

    // No sound track at all: retrying cannot help, and it is most likely a video
    // for another option of the same event (a tree video sent as a recitation).
    // Sound, but no recitation in it (a tree video with wind or traffic): fewer than
    // NOTHING_HEARD_SHARE of the stanzas even possibly heard. Handled the same way.
    const maybeHeard = data.results.filter((r) => r.outcome === "pass" || r.outcome === "borderline").length;
    const nothingHeard = data.outcome === "failed" && data.results.length > 0 && maybeHeard / data.results.length < NOTHING_HEARD_SHARE;
    if (isNoAudio(data.error) || nothingHeard) {
      await decideNoAudio(p, stored, job, nothingHeard && !isNoAudio(data.error) ? "noRecitation" : "noSound");
      await dropFromQueue(id);
      return { status: (await readJson<VerifierVerdict>(p.verdict))?.result ?? "checking" };
    }

    if (data.outcome === "retry") {
      await store.putIfAbsent(`${X}released/${id}/${n}.json`, JSON.stringify({ error: data.error ?? null, at: now().toISOString() }));
      if (n < maxAttempts && !v1?.permanent) return { status: "checking" };
      const why = v1?.permanent ? "could not check the video" : `could not read the video after ${n} tries`;
      await decide(p, stored, uncertain(`The recitation checker ${why}: ${(data.error ?? "").slice(0, 200)}`),
        v1?.model ?? "none", v1?.raw ?? JSON.stringify(data), [], job.promptSha256, job.optionSha256, job.seenBefore);
      await dropFromQueue(id);
      return { status: "UNCERTAIN" };
    }

    const heard = data.results.filter((r) => r.outcome === "pass").length;
    const total = data.results.length;
    const missed = data.results.filter((r) => r.outcome !== "pass").map((r) => r.stanza);
    let result: LlmVerdict["result"] = data.outcome === "passed" ? "PASS" : data.outcome === "failed" ? "FAIL" : "UNCERTAIN";
    const reasons = [`${heard} of ${total} stanzas were heard in the recording.`];
    if (data.inOrder !== undefined) reasons.push(data.inOrder ? "They came in the order of the piece." : "They did not come in the order of the piece.");
    // Gaze is a hint, never a FAIL: looking away a lot only sends a PASS to a person.
    const g = data.gaze;
    if (g?.error) reasons.push(`The gaze check could not run: ${g.error.slice(0, 150)}`);
    else if (g?.noFace) reasons.push(`The face was visible only ${g.facePct ?? 0}% of the time, too little to tell whether the words were read.`);
    else if (g && g.awayPct !== undefined) {
      const glance = g.stanzaGlancePct !== undefined ? `, including just before ${g.stanzaGlancePct}% of the stanzas` : "";
      reasons.push(`The singer looked away from the camera ${g.awayPct}% of the time${glance}.`);
      if (g.flag && result === "PASS") {
        result = "UNCERTAIN";
        reasons.push("That may mean the words were being read, so a person should watch the video.");
      }
    }
    if (data.error) reasons.push(`Checker note: ${data.error.slice(0, 250)}`);
    const verdict: LlmVerdict = {
      result, score: total ? Math.round((heard / total) * 100) / 100 : 0, reasons,
      count: heard, findings: missed.length ? [`Not heard: ${missed.slice(0, 30).join(", ")}`.slice(0, 300)] : [],
    };
    // The worker's sound fingerprint catches the same recording re-encoded or trimmed;
    // the exact-file match found when the job was queued comes first.
    let soundNote: string | null = null;
    if (similarity && data.audioPrint) {
      const { meta } = stored.envelope;
      const owner = { userId: stored.userId, eventId: meta.eventId, participationId: meta.participationId, seqNum: meta.seqNum };
      soundNote = await recordAndMatchSound(store, stored.template, owner, data.audioPrint)
        .then((m) => describeMatches(m, owner))
        .catch((err) => { console.warn("[verifier] sound similarity failed:", (err as Error).message); return null; });
    }
    const final = await decide(p, stored, verdict, v1?.model ?? "mms-fa-int8 recitation worker (Hetzner)", v1?.raw ?? JSON.stringify(data), [],
      job.promptSha256, job.optionSha256, job.seenBefore ?? soundNote);
    await dropFromQueue(id);
    return { status: final.result };
  }

  // ---------------------------------------------------------------- recital worker, contract v1
  //
  // The same queue as above, in the ML verifier contract's shapes: a claim returns a
  // CheckRequest with a lease token, heartbeats keep the lease alive, and the result is a
  // CheckResult posted once per claim (first write wins). Signatures are checked by the route.

  function jobIdOfV1(jobId: string): string {
    const m = /^([0-9a-f]{24}):(.+)$/.exec(jobId);
    if (!m || m[2] !== RECITAL_STAGE) throw new ApiError(404, "No such job.");
    return m[1]!;
  }

  /** POST /ml/v1/jobs/claim: the next recital as a CheckRequest, or null when there is none. */
  async function claimJob(kinds: string[]) {
    if (!kinds.includes("recitation")) return null;
    const claimed = await claimRecitation();
    if (!claimed) return null;
    const { job, stored } = await jobContext(claimed.id);
    const ev = await readJson<VerifierEvent>(eventKeys(job.template, job.version, job.eventId).published);
    const option = ev?.options.find((o) => o.id === stored.envelope.meta.optionId);
    const jobId = `${claimed.id}:${RECITAL_STAGE}`;
    const ext = (job.videoKey.split(".").pop() ?? "").toLowerCase();
    return {
      jobId,
      leaseToken: claimed.leaseToken,
      leaseUntil: new Date(now().getTime() + claimTimeoutMs).toISOString(),
      attempt: claimed.tries,
      request: {
        contractVersion: ML_CONTRACT_VERSION,
        jobId,
        kind: "recitation" as const,
        model: RECITAL_MODEL,
        deadline: new Date(Date.parse(job.queuedAt) + RECITAL_DEADLINE_MS).toISOString(),
        // Uploads made before /v1/uploads carry no sha256 or size; the worker hashes what it downloads.
        evidence: [{ role: "video" as const, url: claimed.clips[0]!.url, sha256: null, bytes: null,
          mime: ext === "mov" ? "video/quicktime" : ext === "3gp" ? "video/3gpp" : "video/mp4" }],
        task: {
          templateId: job.template,
          versionId: `${job.template}@${job.version}`,
          option: option
            ? { id: option.id, label: option.label, creatorNotes: option.description }
            : { id: stored.envelope.meta.optionId, label: { en: stored.envelope.meta.optionId, hi: "" }, creatorNotes: "" },
          recitation: { textId: "paani-baawni", textVersion: "1", stanzas: RECITATION_STANZAS.length },
          locale: "hi" as const,
        },
        history: [],
      },
    };
  }

  /** POST /ml/v1/jobs/:jobId/heartbeat: extends the lease; 409 once it was lost. */
  async function heartbeatJob(jobId: string, leaseToken: string) {
    const id = jobIdOfV1(jobId);
    const lease = await leasesOf(id);
    if (!lease.live || lease.token !== leaseToken) throw new ApiError(409, "This lease has expired or belongs to another worker.");
    await store.put(`${X}heartbeats/${id}/${lease.n}.json`, JSON.stringify({ at: now().toISOString() }));
    return { jobId, leaseUntil: new Date(now().getTime() + claimTimeoutMs).toISOString() };
  }

  /** POST /ml/v1/jobs/:jobId/result: the worker's CheckResult becomes the verdict. */
  async function finishJob(jobId: string, leaseToken: string, result: CheckResultDto) {
    const id = jobIdOfV1(jobId);
    if (result.jobId !== jobId) throw new ApiError(400, "result.jobId does not match the path.");
    const raw = JSON.stringify(result);
    const hash = sha256(raw);
    const { n, token } = await leasesOf(id);
    const resultKey = `${X}results/${id}/${n}.json`;
    const prior = await readJson<{ sha256: string; status: "done" | "requeued" }>(resultKey);
    if (prior) {
      if (prior.sha256 === hash) return { jobId, status: prior.status, duplicate: true };
      throw new ApiError(409, "A different result was already stored for this job.");
    }
    if (n === 0 || token !== leaseToken) throw new ApiError(409, "This lease has expired or belongs to another worker.");
    const data = workerResultOf(result);
    const model = `${result.model.id}@${result.model.version}`;
    const { status } = await finishRecitation(id, data, { raw, model, permanent: result.status === "permanent_error" });
    const state = status === "checking" ? "requeued" as const : "done" as const;
    if (state === "done" && result.status === "completed" && result.result?.metrics.kind === "recitation") {
      // Kept for the v1 status reply (the 29-stanza strip); the sound print is left out.
      const { audioPrint: _omit, ...metrics } = result.result.metrics as Record<string, unknown>;
      await store.putIfAbsent(`${X}metrics/${id}.json`, JSON.stringify(metrics));
    }
    await store.putIfAbsent(resultKey, JSON.stringify({ sha256: hash, status: state, at: now().toISOString() }));
    return { jobId, status: state, duplicate: false };
  }

  /** The recital metrics the worker reported for one submission (v1), or null. */
  async function recitalMetrics(userId: string, template: string, eventId: string, participationId: string, seqNum: number) {
    const p = paths(template, userId, eventId, participationId, seqNum);
    return readJson<Record<string, unknown>>(`${X}metrics/${jobIdOf(p.submission)}.json`);
  }

  /** A v1 CheckResult in the shape finishRecitation decides on, with our own thresholds. */
  function workerResultOf(r: CheckResultDto): WorkerResultDto {
    if (r.status !== "completed") return { outcome: "retry", results: [], error: `${r.error!.code}: ${r.error!.message}`.slice(0, 1000) };
    const m = r.result!.metrics;
    if (m.kind !== "recitation") throw new ApiError(400, "A recital job needs recitation metrics.");
    const rm = m as Extract<typeof m, { kind: "recitation" }>;
    const flags = r.result!.flags ?? [];
    if (flags.includes("NO_AUDIO_TRACK")) {
      return { outcome: "failed", results: [], error: `NO_AUDIO: ${r.result!.reasons[0]!.text.en}`.slice(0, 1000) };
    }
    const outcomeOf = { heard: "pass", weak: "borderline", missed: "fail" } as const;
    const results = rm.perStanza.map((s) => ({
      stanza: s.stanzaId ?? String(s.index),
      outcome: outcomeOf[s.status],
      ...(s.logScore !== undefined ? { score: s.logScore } : {}),
      ...(s.decoyMax !== undefined ? { decoyMax: s.decoyMax } : {}),
      ...(s.startMs != null ? { seconds: Math.round(s.startMs / 100) / 10 } : {}),
      detail: s.status === "heard" ? "Heard" : s.status === "weak" ? "Possibly heard, unclear" : "Not heard",
    }));
    const total = results.length || rm.stanzasTotal;
    const coverage = total ? results.filter((x) => x.outcome === "pass").length / total : rm.coverage;
    const outcome = coverage >= RECITAL_PASS_COVERAGE && rm.inOrder ? "passed" : coverage < RECITAL_FAIL_COVERAGE ? "failed" : "review";
    return {
      outcome, results, inOrder: rm.inOrder,
      ...(rm.gaze ? { gaze: rm.gaze } : {}),
      ...(rm.audioPrint ? { audioPrint: rm.audioPrint } : {}),
    };
  }

  /**
   * The worker says "NO_AUDIO: ..." when the video has no sound track. Older workers
   * pass on ffmpeg's own words, which are recognised too.
   */
  function isNoAudio(error?: string) {
    return !!error && (/^NO_AUDIO\b/.test(error) || /does not contain any stream|matches no streams/i.test(error));
  }

  /**
   * A "recitation" video with no sound. When the event has exactly one photo/video
   * option (check "llm") and the submission carries the video's frames, it is checked
   * against that option instead, with a note saying so. Otherwise it fails with a
   * reason the participant can act on.
   */
  async function decideNoAudio(p: ReturnType<typeof paths>, stored: Stored, job: ExternalJob, kind: "noSound" | "noRecitation") {
    const what = kind === "noSound" ? "This video has no sound" : "No Paani Baawni recitation could be heard in this video";
    const { meta, data } = stored.envelope;
    const ev = await readJson<VerifierEvent>(eventKeys(stored.template, stored.version, meta.eventId).published);
    const others = (ev?.options ?? []).filter((o) => o.check !== "recitation");
    const hasFrames = Array.isArray(data.photoUrls) && data.photoUrls.some((u) => typeof u === "string");
    if (others.length === 1 && hasFrames && inputBuilderFor(stored.template, stored.version)) {
      const option = others[0]!;
      const catalog = await loadCatalog(store, stored.template, stored.version);
      const note = `${what}, so it was checked as "${option.label.en.slice(0, 80)}" instead of a recitation.`;
      await judgeWithLlm(p, stored, option, catalog, sha256(JSON.stringify(option)), { note });
      return;
    }
    const reasons = [kind === "noSound"
      ? "This video has no sound, so it cannot be checked as a Paani Baawni recitation."
      : "No Paani Baawni recitation could be heard in this video, only other sound."];
    reasons.push(others.length
      ? "Is this the right activity? If it is a tree video, send it again under the tree option."
      : kind === "noSound" ? "Record the recitation again with the sound on." : "Record it again, reciting clearly close to the phone.");
    await decide(p, stored, { result: "FAIL", score: 0, reasons }, "none", "", [], job.promptSha256, job.optionSha256, job.seenBefore);
  }

  function uncertain(reason: string): LlmVerdict {
    return { result: "UNCERTAIN", score: 0, reasons: [reason] };
  }

  /** Files this submission's fingerprints; a sentence when an earlier submission shares one. Never fails a check. */
  async function seenBeforeOf(stored: Stored, prints: { kind: "photo" | "video"; print: string }[]): Promise<string | null> {
    if (!similarity || !prints.length) return null;
    const { meta } = stored.envelope;
    const owner = { userId: stored.userId, eventId: meta.eventId, participationId: meta.participationId, seqNum: meta.seqNum };
    try {
      return describeMatches(await recordAndMatch(store, stored.template, owner, prints), owner, typeof stored.envelope.data.videoUrl === "string");
    } catch (err) {
      console.warn("[verifier] similarity check failed:", (err as Error).message);
      return null;
    }
  }

  async function decide(p: ReturnType<typeof paths>, stored: Stored, v: LlmVerdict, model: string, raw: string,
    historyKeys: string[], promptSha256: string, optionSha256: string, seenBefore?: string | null) {
    // A match is never proof, so it never fails anyone: a PASS goes to a person instead.
    if (seenBefore) v = { ...v, result: v.result === "PASS" ? "UNCERTAIN" : v.result, reasons: [...v.reasons.slice(0, 4), seenBefore] };
    const verdict: VerifierVerdict = {
      ...v, model, promptSha256, optionSha256, historyKeys,
      rawOutputSha256: raw ? sha256(raw) : "",
      checkedAt: now().toISOString(),
    };
    // putIfAbsent: a verdict, once written, is final.
    if (!(await store.putIfAbsent(p.verdict, JSON.stringify(verdict)))) return verdict;
    const { meta } = stored.envelope;
    await indexBestEffort({
      key: p.submission, template: stored.template, version: stored.version, userId: stored.userId,
      participationId: meta.participationId, seqNum: meta.seqNum, eventId: meta.eventId, optionId: meta.optionId,
      status: v.result, score: v.score, submittedAt: stored.submittedAt, checkedAt: verdict.checkedAt, verdictKey: p.verdict,
    });
    return verdict;
  }

  return {
    saveEvent, publishEvent, getEvent, listEvents, options, submit, status, claimRecitation, finishRecitation,
    claimJob, heartbeatJob, finishJob, recitalMetrics, checkOnce,
    /** Waits until queued checks finish (tests, and serverless hosts that must not return early). */
    idle: () => queue,
  };
}

export type Verifier = ReturnType<typeof createVerifier>;
