import { randomUUID } from "crypto";
import type { CheckResultDto } from "@repo/shared";
import { ApiError } from "../../utils/api-response.js";
import { NOTHING_HEARD_SHARE, RECITAL_FAIL_COVERAGE, RECITAL_PASS_COVERAGE } from "./verifier.service.js";
import type { VerifierStore } from "./verifier.store.js";

/**
 * The check that starts on its own when a video lands in R2 (Tannistha, 2026-11-28). First step:
 * is it a tree plantation or a Paani Baawni recital? If it is Paani, the Paani check rules are
 * applied to the same run, so the recital result is ready too.
 *
 *   R2 object-create (verifier/videos/...) -> Cloudflare Queue -> upload Worker's queue()
 *     writes  external/upload-checks/queue/<when>-<uploadId>.json   { uploadId, key, bytes, at }
 *   Hetzner worker  POST /ml/v1/jobs/claim {kinds: [..., "classify"]}  -> job <uploadId>:ml.classify
 *     it runs the whole-recital stanza search (the same run as a recital job) and posts the CheckResult
 *   here: the stanza results decide the class, and for Paani the recital outcome
 *     results/<uploadId>.json   final, written once
 *   front end  GET /v1/uploads/<uploadId>/check  -> queued | checking | done (+ result)
 *
 * Files under external/upload-checks/ (same lease scheme as external/recitation/):
 *   queue/<when>-<uploadId>.json      waiting; removed once there is a result
 *   leases/<uploadId>/<n>.json        the worker's n-th claim, written once
 *   released/<uploadId>/<n>.json      claim n gave up (retry)
 *   heartbeats/<uploadId>/<n>.json    claim n's last heartbeat
 *   results/<uploadId>.json           the answer
 */

export const CLASSIFY_STAGE = "ml.classify";
/** At least this many stanzas clearly heard makes it a Paani recital. */
export const PAANI_MIN_HEARD = 3;

const Y = "external/upload-checks/";
const UPLOAD_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type VideoClass = "tree" | "paani" | "unsure";

export type UploadCheckResult = {
  uploadId: string;
  key: string;
  status: "done" | "failed";
  classification: { class: VideoClass; reason: string; text: string; stanzasHeard: number; stanzasPossible: number; stanzasTotal: number } | null;
  /** Only for class "paani": the Paani check rules applied to the same run. */
  paani: { result: "PASS" | "FAIL" | "UNCERTAIN"; coverage: number; inOrder: boolean; stanzasHeard: number; stanzasTotal: number;
    reasons: string[]; perStanza: unknown[]; gaze?: unknown } | null;
  error: string | null;
  model: string | null;
  checkedAt: string;
};

type Marker = { uploadId: string; key: string; bytes?: number; at?: string };

export type UploadChecksDeps = {
  store: VerifierStore;
  /** A signed GET link the worker can download the video from. */
  clipUrl: (key: string) => Promise<string>;
  now?: () => Date;
  claimTimeoutMs?: number;
  maxAttempts?: number;
};

/** The class and, for Paani, the recital outcome, from one whole-recital CheckResult. */
export function classify(result: CheckResultDto): Pick<UploadCheckResult, "classification" | "paani"> {
  const r = result.result!;
  const m = r.metrics as any;
  if ((r.flags ?? []).includes("NO_AUDIO_TRACK") || m?.kind !== "recitation") {
    return {
      classification: { class: "tree", reason: "NO_AUDIO", text: "The video has no sound, so it is not a recital.",
        stanzasHeard: 0, stanzasPossible: 0, stanzasTotal: 0 },
      paani: null,
    };
  }
  const per: any[] = Array.isArray(m.perStanza) ? m.perStanza : [];
  const total = per.length || Number(m.stanzasTotal) || 0;
  const heard = per.filter((s) => s.status === "heard").length;
  const possible = per.filter((s) => s.status === "heard" || s.status === "weak").length;
  const counts = { stanzasHeard: heard, stanzasPossible: possible, stanzasTotal: total };
  if (!total || possible / total < NOTHING_HEARD_SHARE) {
    return { classification: { class: "tree", reason: "NO_RECITATION_HEARD",
      text: `No Paani Baawni recitation could be heard (${possible} of ${total} stanzas even possibly heard).`, ...counts }, paani: null };
  }
  if (heard < PAANI_MIN_HEARD) {
    return { classification: { class: "unsure", reason: "TOO_LITTLE_HEARD",
      text: `Only ${heard} stanza(s) clearly heard and ${possible} possibly; a person should look.`, ...counts }, paani: null };
  }
  const coverage = heard / total;
  const inOrder = Boolean(m.inOrder);
  const outcome = coverage >= RECITAL_PASS_COVERAGE && inOrder ? "PASS" : coverage < RECITAL_FAIL_COVERAGE ? "FAIL" : "UNCERTAIN";
  return {
    classification: { class: "paani", reason: "RECITATION_HEARD", text: `${heard} of ${total} Paani Baawni stanzas heard.`, ...counts },
    paani: {
      result: outcome, coverage: Math.round(coverage * 10000) / 10000, inOrder, stanzasHeard: heard, stanzasTotal: total,
      reasons: (r.reasons ?? []).map((x) => x.text.en), perStanza: per, ...(m.gaze ? { gaze: m.gaze } : {}),
    },
  };
}

export function createUploadChecks(deps: UploadChecksDeps) {
  const { store } = deps;
  const now = deps.now ?? (() => new Date());
  const claimTimeoutMs = deps.claimTimeoutMs ?? 30 * 60 * 1000;
  const maxAttempts = deps.maxAttempts ?? 3;

  const readJson = async <T>(key: string): Promise<T | null> => {
    const t = await store.getText(key);
    return t ? (JSON.parse(t) as T) : null;
  };
  const idOfJob = (jobId: string) => {
    const m = /^([A-Za-z0-9_-]{1,64}):(.+)$/.exec(jobId);
    if (!m || m[2] !== CLASSIFY_STAGE) throw new ApiError(404, "No such job.");
    return m[1]!;
  };
  const markers = async (id?: string) =>
    (await store.list(`${Y}queue/`)).filter((k) => !id || k.endsWith(`-${id}.json`));

  async function leasesOf(id: string) {
    const n = (await store.list(`${Y}leases/${id}/`)).length;
    if (n === 0) return { n, live: false };
    if (await store.getText(`${Y}released/${id}/${n}.json`)) return { n, live: false };
    const lease = await readJson<{ claimedAt: string; token: string }>(`${Y}leases/${id}/${n}.json`);
    const beat = await readJson<{ at: string }>(`${Y}heartbeats/${id}/${n}.json`);
    const last = Math.max(lease ? Date.parse(lease.claimedAt) : 0, beat ? Date.parse(beat.at) : 0);
    return { n, live: !!lease && now().getTime() - last < claimTimeoutMs, token: lease?.token };
  }

  async function save(id: string, rec: UploadCheckResult) {
    const created = await store.putIfAbsent(`${Y}results/${id}.json`, JSON.stringify(rec));
    for (const k of await markers(id)) await store.delete?.(k);
    if (created) {
      // Best effort: the upload's own record carries the class too (uploads/<id>.json, written by /complete).
      const up = await readJson<Record<string, unknown>>(`uploads/${id}.json`).catch(() => null);
      if (up && rec.classification) {
        await store.put(`uploads/${id}.json`, JSON.stringify({ ...up, classification: rec.classification.class }), "application/json")
          .catch(() => {});
      }
    }
    return created;
  }

  /** The next video to classify, as a CheckRequest with a lease, or null. Oldest first. */
  async function claim() {
    for (const qkey of await markers()) {
      const marker = await readJson<Marker>(qkey).catch(() => null);
      const id = marker?.uploadId;
      if (!marker || !id || !UPLOAD_ID.test(id) || (await store.getText(`${Y}results/${id}.json`))) {
        await store.delete?.(qkey);
        continue;
      }
      const { n, live } = await leasesOf(id);
      if (live) continue;
      if (n >= maxAttempts) {
        await save(id, { uploadId: id, key: marker.key, status: "failed", classification: null, paani: null,
          error: `The checker gave up after ${n} tries.`, model: null, checkedAt: now().toISOString() });
        continue;
      }
      const leaseToken = randomUUID();
      if (!(await store.putIfAbsent(`${Y}leases/${id}/${n + 1}.json`, JSON.stringify({ claimedAt: now().toISOString(), token: leaseToken })))) continue;
      const jobId = `${id}:${CLASSIFY_STAGE}`;
      const ext = (marker.key.split(".").pop() ?? "").toLowerCase();
      return {
        jobId, leaseToken, attempt: n + 1,
        leaseUntil: new Date(now().getTime() + claimTimeoutMs).toISOString(),
        request: {
          contractVersion: "1", jobId, kind: "classify" as const,
          evidence: [{ role: "video" as const, url: await deps.clipUrl(marker.key), sha256: null, bytes: marker.bytes ?? null,
            mime: ext === "mov" ? "video/quicktime" : ext === "3gp" ? "video/3gpp" : "video/mp4" }],
          task: { classes: ["tree", "paani"], recitation: { textId: "paani-baawni", textVersion: "1" } },
          history: [],
        },
      };
    }
    return null;
  }

  async function heartbeat(jobId: string, leaseToken: string) {
    const id = idOfJob(jobId);
    const lease = await leasesOf(id);
    if (!lease.live || lease.token !== leaseToken) throw new ApiError(409, "This lease has expired or belongs to another worker.");
    await store.put(`${Y}heartbeats/${id}/${lease.n}.json`, JSON.stringify({ at: now().toISOString() }));
    return { jobId, leaseUntil: new Date(now().getTime() + claimTimeoutMs).toISOString() };
  }

  /** The worker's CheckResult (the whole-recital stanza search) becomes the class, and the Paani outcome. */
  async function finish(jobId: string, leaseToken: string, result: CheckResultDto) {
    const id = idOfJob(jobId);
    if (result.jobId !== jobId) throw new ApiError(400, "result.jobId does not match the path.");
    if (await store.getText(`${Y}results/${id}.json`)) return { jobId, status: "done" as const, duplicate: true };
    const { n, live, token } = await leasesOf(id);
    if (n === 0 || !live || token !== leaseToken) throw new ApiError(409, "This lease has expired or belongs to another worker.");
    const marker = (await markers(id))[0];
    const key = marker ? (await readJson<Marker>(marker))?.key ?? "" : "";
    const model = `${result.model.id}@${result.model.version}`;
    if (result.status === "retryable_error") {
      await store.putIfAbsent(`${Y}released/${id}/${n}.json`, JSON.stringify({ error: result.error ?? null, at: now().toISOString() }));
      return { jobId, status: "requeued" as const, duplicate: false };
    }
    const rec: UploadCheckResult = result.status === "completed"
      ? { uploadId: id, key, status: "done", ...classify(result), error: null, model, checkedAt: now().toISOString() }
      : { uploadId: id, key, status: "failed", classification: null, paani: null,
          error: `${result.error?.code}: ${result.error?.message}`.slice(0, 1000), model, checkedAt: now().toISOString() };
    await save(id, rec);
    return { jobId, status: "done" as const, duplicate: false };
  }

  /** GET /v1/uploads/<uploadId>/check: where the check is, and its result once done. */
  async function status(uploadId: string) {
    if (!UPLOAD_ID.test(uploadId)) throw new ApiError(404, "No such upload.");
    const result = await readJson<UploadCheckResult>(`${Y}results/${uploadId}.json`);
    if (result) return { uploadId, state: "done" as const, result };
    if ((await markers(uploadId)).length) {
      const { live } = await leasesOf(uploadId);
      return { uploadId, state: live ? "checking" as const : "queued" as const, result: null };
    }
    const up = await store.getText(`uploads/${uploadId}.json`);
    if (!up) throw new ApiError(404, "No such upload.");
    // Uploaded, but R2's notification has not arrived yet (it can take a few seconds).
    return { uploadId, state: "queued" as const, result: null };
  }

  return { claim, heartbeat, finish, status };
}

export type UploadChecks = ReturnType<typeof createUploadChecks>;
