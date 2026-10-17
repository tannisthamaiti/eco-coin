import crypto from "crypto";
import {
  RECITATION_SAMPLE_SIZE,
  RECITATION_STANZAS,
  type RecitationAttemptDto,
  type RecitationClipResult,
  type RecitationStatus,
  type ReviewRecitationDto,
  type SubmitRecitationDto,
  type WorkerJobDto,
  type WorkerResultDto,
} from "@repo/shared";
import { ApiError } from "../../../utils/api-response.js";
import { publicVideoUrl, r2Video } from "../../upload/video-storage.js";
import { recitationIndexFromEnv, type RecitationIndexRow } from "../recitation.index.js";
import { recitationStore, type RecitationStore } from "../recitation.store.js";

/**
 * Paani Baawni recitation, kept in R2 like the mini-app verifier (no database).
 * Keys, relative to the recitation folder:
 *
 *   attempts/<user>/<id>.json      stanzas asked                 written at start
 *   submissions/<user>/<id>.json   clips sent                    once: a second submit is refused
 *   jobs/<id>.json                 whose attempt this id is      lets the worker and officers find it
 *   queue/<submitted>-<id>.json    waiting for the worker        removed once a result is written
 *   leases/<id>/<n>.json           the worker's n-th claim       once per n: two workers cannot share one
 *   released/<id>/<n>.json         claim n gave up (retry)       the next claim need not wait for the timeout
 *   results/<user>/<id>.json       the worker's outcome          once
 *   review/<id>.json               waiting for an officer        removed once decided
 *   decisions/<user>/<id>.json     approved or rejected          once: two officers cannot both decide
 *   rewards/<id>.json              reward due for an approval    once: approving twice cannot pay twice
 *
 * The status is worked out from which of these files exist.
 */

/** Statuses in which a user already has an attempt going; they get that one back instead of a new sample. */
const OPEN: RecitationStatus[] = ["recording", "queued", "processing", "passed", "review"];

/** What an officer may decide on. A failed attempt can still be approved by a person who listened. */
const DECIDABLE: RecitationStatus[] = ["passed", "review", "failed"];

const STANZA_BY_ID = new Map(RECITATION_STANZAS.map((s) => [s.id, s]));

const MAX_TRIES = Number(process.env.RECITATION_MAX_TRIES ?? 3);
const CLAIM_TIMEOUT_MIN = Number(process.env.RECITATION_CLAIM_TIMEOUT_MIN ?? 30);

export const recitationReward = (): number => {
  const n = Number(process.env.RECITATION_REWARD ?? 52);
  return Number.isInteger(n) && n > 0 ? n : 52;
};

type AttemptFile = { id: string; userId: string; stanzas: string[]; createdAt: string };
type SubmissionFile = { clips: { stanza: string; key: string }[]; submittedAt: string };
type ResultFile = { status: RecitationStatus; results: RecitationClipResult[]; error: string | null; tries: number; checkedAt: string };
type DecisionFile = { status: "approved" | "rejected"; reason: string | null; decidedBy: string; decidedAt: string };

type Loaded = {
  attempt: AttemptFile;
  submission: SubmissionFile | null;
  result: ResultFile | null;
  decision: DecisionFile | null;
  tries: number;
  status: RecitationStatus;
};

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const stamp = (d: Date) => d.toISOString().replace(/[-:.TZ]/g, "").slice(0, 17);

let now = () => new Date();
let index = recitationIndexFromEnv();
/** Where a user's own uploaded videos sit; a submitted clip must be one of them. */
let videoPrefix = (userId: string) => `videos/${userId}/`;
/** A link the worker or an officer can download a clip from. Default: the bucket's public address. */
let clipUrl = async (key: string): Promise<string | null> => {
  const r2 = r2Video();
  return r2 ? publicVideoUrl(r2, key) : null;
};
/**
 * Hosts set these: the Vercel trial keeps clips in a folder the public domain
 * blocks, so it hands out short-lived signed links instead; tests fix the clock
 * and capture index rows.
 */
export function setRecitationDeps(deps: {
  now?: () => Date;
  index?: (row: RecitationIndexRow) => Promise<void>;
  videoPrefix?: (userId: string) => string;
  clipUrl?: (key: string) => Promise<string | null>;
}) {
  if (deps.now) now = deps.now;
  if (deps.index) index = deps.index;
  if (deps.videoPrefix) videoPrefix = deps.videoPrefix;
  if (deps.clipUrl) clipUrl = deps.clipUrl;
}

function store(): RecitationStore {
  const s = recitationStore();
  if (!s) throw new ApiError(503, "Storage is not set up, so recitations cannot be saved.");
  return s;
}

async function readJson<T>(key: string): Promise<T | null> {
  const text = await store().getText(key);
  return text ? (JSON.parse(text) as T) : null;
}

const keys = (userId: string, id: string) => ({
  attempt: `attempts/${userId}/${id}.json`,
  submission: `submissions/${userId}/${id}.json`,
  result: `results/${userId}/${id}.json`,
  decision: `decisions/${userId}/${id}.json`,
  job: `jobs/${id}.json`,
  review: `review/${id}.json`,
  reward: `rewards/${id}.json`,
});

/** The worker's claims for an attempt: how many, and whether the latest is still live. */
async function leases(id: string) {
  const n = (await store().list(`leases/${id}/`)).length;
  if (n === 0) return { n, live: false };
  if (await store().getText(`released/${id}/${n}.json`)) return { n, live: false };
  const lease = await readJson<{ claimedAt: string }>(`leases/${id}/${n}.json`);
  const age = lease ? now().getTime() - Date.parse(lease.claimedAt) : Infinity;
  return { n, live: age < CLAIM_TIMEOUT_MIN * 60_000 };
}

async function load(userId: string, id: string): Promise<Loaded | null> {
  if (!ID.test(id)) return null;
  const k = keys(userId, id);
  const attempt = await readJson<AttemptFile>(k.attempt);
  if (!attempt) return null;
  const [submission, result, decision, lease] = await Promise.all([
    readJson<SubmissionFile>(k.submission), readJson<ResultFile>(k.result), readJson<DecisionFile>(k.decision), leases(id),
  ]);
  const status: RecitationStatus =
    decision?.status ?? result?.status ?? (submission ? (lease.live ? "processing" : "queued") : "recording");
  return { attempt, submission, result, decision, tries: lease.n, status };
}

async function jobOwner(id: string): Promise<string> {
  const job = ID.test(id) ? await readJson<{ userId: string }>(`jobs/${id}.json`) : null;
  if (!job) throw new ApiError(404, "Recitation not found");
  return job.userId;
}

function toDto(l: Loaded): RecitationAttemptDto {
  return {
    id: l.attempt.id,
    status: l.status,
    stanzas: l.attempt.stanzas.map((id) => ({ id, lines: STANZA_BY_ID.get(id)?.lines ?? [] })),
    clips: l.submission?.clips ?? [],
    results: l.result?.results ?? [],
    reason: l.decision?.reason ?? null,
    reward: recitationReward(),
    createdAt: l.attempt.createdAt,
    submittedAt: l.submission?.submittedAt ?? null,
    checkedAt: l.result?.checkedAt ?? null,
    decidedAt: l.decision?.decidedAt ?? null,
  };
}

/** Best-effort copy of the machine outcome into the Supabase index. */
async function mirror(l: Loaded) {
  if (!l.submission) return;
  const passed = l.result?.results.filter((r) => r.outcome === "pass").length ?? 0;
  try {
    await index({
      userId: l.attempt.userId, attemptId: l.attempt.id, status: l.result?.status ?? l.status,
      score: l.result && l.result.results.length ? passed / l.result.results.length : null,
      submittedAt: l.submission.submittedAt, checkedAt: l.result?.checkedAt ?? null,
      resultKey: l.result ? keys(l.attempt.userId, l.attempt.id).result : null,
    });
  } catch (err) {
    console.warn("[Recitation] index write failed:", (err as Error).message);
  }
}

/** A random sample, in random order. crypto, not Math.random, so the order cannot be predicted. */
function sampleStanzas(n: number): string[] {
  const ids = RECITATION_STANZAS.map((s) => s.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids.slice(0, Math.min(n, ids.length));
}

async function ownAttempt(userId: string, id: string): Promise<Loaded> {
  const l = await load(userId, id);
  if (!l) throw new ApiError(404, "Recitation not found");
  return l;
}

const attemptIds = async (userId: string) =>
  (await store().list(`attempts/${userId}/`)).map((k) => k.slice(k.lastIndexOf("/") + 1, -".json".length));

export async function startRecitation(userId: string): Promise<RecitationAttemptDto> {
  const ids = await attemptIds(userId);
  const latest = ids.length ? await load(userId, ids[ids.length - 1]!) : null;
  if (latest && OPEN.includes(latest.status)) return toDto(latest);

  const at = now();
  const attempt: AttemptFile = {
    id: `${stamp(at)}-${crypto.randomUUID().slice(0, 8)}`,
    userId, stanzas: sampleStanzas(RECITATION_SAMPLE_SIZE), createdAt: at.toISOString(),
  };
  await store().putIfAbsent(keys(userId, attempt.id).attempt, JSON.stringify(attempt));
  return toDto({ attempt, submission: null, result: null, decision: null, tries: 0, status: "recording" });
}

export async function submitRecitation(userId: string, id: string, data: SubmitRecitationDto): Promise<RecitationAttemptDto> {
  const l = await ownAttempt(userId, id);
  if (l.status !== "recording") throw new ApiError(409, "This recitation was already sent.");

  // Exactly one clip for each stanza that was asked for, nothing else.
  const asked = new Set(l.attempt.stanzas);
  const given = data.clips.map((c) => c.stanza);
  if (given.length !== asked.size || new Set(given).size !== given.length || given.some((s) => !asked.has(s))) {
    throw new ApiError(400, "Record every stanza you were given, once each, before sending.");
  }
  // Only videos this user uploaded, the same rule the upload route enforces.
  const prefix = videoPrefix(userId);
  if (data.clips.some((c) => !c.key.startsWith(prefix) || c.key.includes(".."))) {
    throw new ApiError(403, "One of these videos does not belong to you.");
  }

  const k = keys(userId, id);
  const submission: SubmissionFile = { clips: data.clips, submittedAt: now().toISOString() };
  if (!(await store().putIfAbsent(k.submission, JSON.stringify(submission)))) {
    throw new ApiError(409, "This recitation was already sent.");
  }
  await store().put(k.job, JSON.stringify({ userId }));
  await store().put(`queue/${stamp(new Date(submission.submittedAt))}-${id}.json`, JSON.stringify({ userId, id }));
  const queued: Loaded = { ...l, submission, status: "queued" };
  await mirror(queued);
  return toDto(queued);
}

export async function myRecitations(userId: string): Promise<RecitationAttemptDto[]> {
  const ids = (await attemptIds(userId)).reverse().slice(0, 10);
  const loaded = await Promise.all(ids.map((id) => load(userId, id)));
  return loaded.filter((l): l is Loaded => !!l).map(toDto);
}

export async function getRecitation(userId: string, id: string): Promise<RecitationAttemptDto> {
  return toDto(await ownAttempt(userId, id));
}

/** For officers: attempts waiting on a person, oldest first, with playable clip links. */
export async function recitationQueue(statuses: RecitationStatus[] = ["passed", "review"]) {
  const out = [];
  for (const key of await store().list("review/")) {
    const marker = await readJson<{ userId: string; id: string }>(key);
    const l = marker ? await load(marker.userId, marker.id) : null;
    if (!l || !statuses.includes(l.status)) continue;
    out.push({
      ...toDto(l),
      // The officer screen shows accountId; profiles live in the old database, so the user id stands in for now.
      accountId: l.attempt.userId,
      userId: l.attempt.userId,
      clipUrls: Object.fromEntries(await Promise.all((l.submission?.clips ?? []).map(async (c) => [c.stanza, await clipUrl(c.key)] as const))),
    });
  }
  return out.sort((a, b) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? "")).slice(0, 100);
}

// ---------- the background worker (apps/recitation-worker) ----------
//
// The worker never touches storage credentials: it asks the API for the next job
// and posts the result back. Only this module knows where attempts are kept.

/** Writes the final machine result once, then moves the attempt from the worker's queue to the officers'. */
async function finish(l: Loaded, status: RecitationStatus, results: RecitationClipResult[], error: string | null): Promise<boolean> {
  const k = keys(l.attempt.userId, l.attempt.id);
  const result: ResultFile = { status, results, error, tries: l.tries, checkedAt: now().toISOString() };
  if (!(await store().putIfAbsent(k.result, JSON.stringify(result)))) return false;
  if (DECIDABLE.includes(status)) await store().put(k.review, JSON.stringify({ userId: l.attempt.userId, id: l.attempt.id }));
  for (const q of await store().list("queue/")) if (q.endsWith(`-${l.attempt.id}.json`)) await store().delete(q);
  await mirror({ ...l, result, status });
  return true;
}

/**
 * Hands out the oldest queued attempt, or one whose worker went quiet for longer
 * than the claim timeout (a crashed worker loses nothing). An attempt claimed
 * MAX_TRIES times goes to an officer instead of round again.
 */
export async function claimForWorker(): Promise<WorkerJobDto | null> {
  for (const qkey of await store().list("queue/")) {
    const q = await readJson<{ userId: string; id: string }>(qkey);
    const l = q ? await load(q.userId, q.id) : null;
    if (!l || l.result || !l.submission) {
      await store().delete(qkey);
      continue;
    }
    const { n, live } = await leases(l.attempt.id);
    if (live) continue;
    if (n >= MAX_TRIES) {
      await finish({ ...l, tries: n }, "review", [], `The checker gave up after ${MAX_TRIES} tries`);
      continue;
    }
    const claimed = await store().putIfAbsent(`leases/${l.attempt.id}/${n + 1}.json`, JSON.stringify({ claimedAt: now().toISOString() }));
    if (!claimed) continue; // another worker took this try first
    const clips = await Promise.all(l.submission.clips.map(async (c) => ({ stanza: c.stanza, url: await clipUrl(c.key) })));
    if (clips.some((c) => !c.url)) throw new ApiError(503, "Video storage is not set up, so clips cannot be handed out.");
    await mirror({ ...l, status: "processing" });
    return { id: l.attempt.id, tries: n + 1, clips: clips as { stanza: string; url: string }[] };
  }
  return null;
}

export async function finishFromWorker(id: string, data: WorkerResultDto): Promise<{ status: RecitationStatus }> {
  const l = await ownAttempt(await jobOwner(id), id);
  const { n, live } = await leases(id);
  // Only a claim the worker still holds can be finished; a late answer after the
  // attempt timed out (and may be with another worker) is refused.
  if (l.result || n === 0 || !live) throw new ApiError(409, "This attempt is not being checked any more.");

  if (data.outcome === "retry") {
    await store().putIfAbsent(`released/${id}/${n}.json`, JSON.stringify({ error: data.error ?? null, at: now().toISOString() }));
    if (n < MAX_TRIES) return { status: "queued" };
    await finish({ ...l, tries: n }, "review", data.results, data.error ?? `The checker gave up after ${MAX_TRIES} tries`);
    return { status: "review" };
  }
  if (!(await finish({ ...l, tries: n }, data.outcome, data.results, data.error ?? null))) {
    throw new ApiError(409, "This attempt is not being checked any more.");
  }
  return { status: data.outcome };
}

/**
 * An officer's decision, written once. Approval records the reward as due in R2
 * (rewards/<id>.json, written once, so approving twice cannot pay twice). Paying
 * it into the wallet waits for the wallet's own move off the old database.
 */
export async function reviewRecitation(adminId: string, id: string, data: ReviewRecitationDto): Promise<RecitationAttemptDto> {
  const userId = await jobOwner(id);
  const l = await ownAttempt(userId, id);
  if (!DECIDABLE.includes(l.status)) {
    throw new ApiError(409, `This recitation is ${l.status} and cannot be decided now.`);
  }
  const k = keys(userId, id);
  const decision: DecisionFile = {
    status: data.decision === "APPROVED" ? "approved" : "rejected",
    reason: data.reason ?? null, decidedBy: adminId, decidedAt: now().toISOString(),
  };
  if (!(await store().putIfAbsent(k.decision, JSON.stringify(decision)))) {
    throw new ApiError(409, "This recitation was already decided.");
  }
  if (decision.status === "approved") {
    const amount = recitationReward();
    console.log(`[Recitation] admin ${adminId} approved attempt ${id}; reward of ${amount} recorded as due for user ${userId}`);
    await store().putIfAbsent(k.reward, JSON.stringify({
      attemptId: id, userId, amount, status: "due", approvedBy: adminId, approvedAt: decision.decidedAt,
      stanzas: l.attempt.stanzas, results: l.result?.results ?? [],
    }));
  }
  await store().delete(k.review);
  return toDto({ ...l, decision, status: decision.status });
}
