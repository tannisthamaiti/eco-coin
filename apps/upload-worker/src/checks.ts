import type { R2 } from "./sign";

/**
 * The tree / Paani check queue, kept on this Worker (Tannistha, 2026-11-29: no Vercel in this flow).
 *
 *   queue()  R2 notification -> <prefix>external/upload-checks/queue/<when>-<uploadId>.json
 *   POST /ml/v1/jobs/claim              {kinds:["classify"]}       hel1 worker leases the oldest video
 *   POST /ml/v1/jobs/<id>:ml.classify/heartbeat {leaseToken}       keeps the lease (30 min)
 *   POST /ml/v1/jobs/<id>:ml.classify/result    {leaseToken, result: CheckResult}
 *   GET  /v1/uploads/<id>/check                                     queued | checking | done (+ result)
 *
 * The hel1 worker runs its whole-recital stanza search and posts the CheckResult; the class (and,
 * for Paani, the recital outcome with the Paani rules) is decided here and written once to
 * results/<uploadId>.json. A video that is not Paani (tree or unsure) also carries "tree": hel1's
 * Cerebras tree check of 4 frames (apps/recitation-worker/tree.py). Calls are signed like the verifier's: X-Tapatap-Signature
 * t=<unix>,v1=<hex HMAC-SHA256(ML_WORKER_SECRET, t + "." + body)>. Recitals are not handled here.
 */

export const CLASSIFY_STAGE = "ml.classify";
const PAANI_MIN_HEARD = 3;          // clearly heard stanzas that make it Paani
const NOTHING_HEARD_SHARE = 0.1;    // under this share even possibly heard: no recital, so tree
const PASS_COVERAGE = 0.7;          // Paani rules, same as the verifier
const FAIL_COVERAGE = 0.4;
const LEASE_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const UPLOAD_ID = /^up_[0-9a-f]{24}$/;
const ACCOUNT = /^[A-Za-z0-9_-]{1,64}$/;
const PAST_UPLOADS = 3;

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type Marker = { uploadId: string; key: string; bytes?: number | null; at?: string };
type Result = Record<string, any>;

/** The hel1 worker's tree check of a non-Paani video (tree.py), trimmed to what /check shows. */
function treeOf(t: any) {
  if (!t || typeof t !== "object") return null;
  if (t.error) return { result: null, error: String(t.error).slice(0, 300) };
  return { result: t.result ?? null, score: t.score ?? null, count: t.count ?? null, reasons: t.reasons ?? [],
    findings: t.findings ?? [], species: t.species ?? null, speciesConfidence: t.speciesConfidence ?? null,
    samePlant: typeof t.samePlant === "boolean" ? t.samePlant : null, samePlantNote: t.samePlantNote ?? "",
    // Against the same accountNumber's last 3 uploads: footage reused (fingerprint), same plant/spot (Cerebras).
    reusedUploadId: t.reusedUploadId ?? null, reuseBits: t.reuseBits ?? null,
    samePlaceAsBefore: typeof t.samePlaceAsBefore === "boolean" ? t.samePlaceAsBefore : null,
    samePlaceNote: t.samePlaceNote ?? "", comparedWith: t.comparedWith ?? 0,
    // Is it growing: the matched earlier upload, how long ago, and grown | same | smaller | gone | unclear.
    growth: t.growth ?? null, growthNote: t.growthNote ?? "", growthComparedWith: t.growthComparedWith ?? null,
    daysSinceCompared: t.daysSinceCompared ?? null,
    model: t.model ?? null, frames: t.frames ?? null, error: null };
}

export function classify(result: any) {
  const r = result.result ?? {};
  const m = r.metrics ?? {};
  const tree = treeOf(m.tree);
  if ((r.flags ?? []).includes("NO_AUDIO_TRACK") || m.kind !== "recitation") {
    return { classification: { class: "tree", reason: "NO_AUDIO", text: "The video has no sound, so it is not a recital.",
      stanzasHeard: 0, stanzasPossible: 0, stanzasTotal: 0 }, paani: null, tree };
  }
  const per: any[] = Array.isArray(m.perStanza) ? m.perStanza : [];
  const total = per.length || Number(m.stanzasTotal) || 0;
  const heard = per.filter((s) => s.status === "heard").length;
  const possible = per.filter((s) => s.status === "heard" || s.status === "weak").length;
  const counts = { stanzasHeard: heard, stanzasPossible: possible, stanzasTotal: total };
  if (!total || possible / total < NOTHING_HEARD_SHARE) {
    return { classification: { class: "tree", reason: "NO_RECITATION_HEARD",
      text: `No Paani Baawni recitation could be heard (${possible} of ${total} stanzas even possibly heard).`, ...counts }, paani: null, tree };
  }
  if (heard < PAANI_MIN_HEARD) {
    return { classification: { class: "unsure", reason: "TOO_LITTLE_HEARD",
      text: `Only ${heard} stanza(s) clearly heard and ${possible} possibly; a person should look.`, ...counts }, paani: null, tree };
  }
  const coverage = heard / total;
  const inOrder = Boolean(m.inOrder);
  return {
    classification: { class: "paani", reason: "RECITATION_HEARD", text: `${heard} of ${total} Paani Baawni stanzas heard.`, ...counts },
    paani: {
      result: coverage >= PASS_COVERAGE && inOrder ? "PASS" : coverage < FAIL_COVERAGE ? "FAIL" : "UNCERTAIN",
      coverage: Math.round(coverage * 10000) / 10000, inOrder, stanzasHeard: heard, stanzasTotal: total,
      reasons: (r.reasons ?? []).map((x: any) => x?.text?.en).filter(Boolean), perStanza: per, ...(m.gaze ? { gaze: m.gaze } : {}),
    },
    tree: null,
  };
}

const hexOf = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** null when the signature is good, else the reason. */
export async function checkSignature(header: string | null, raw: string, secret: string, nowS = Math.floor(Date.now() / 1000)) {
  if (!secret || secret.length < 32) return "No worker secret is set on this Worker.";
  const m = /^t=(\d{9,11}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return "Missing or malformed X-Tapatap-Signature.";
  if (Math.abs(nowS - Number(m[1])) > 300) return "Signature timestamp is more than 300 s off.";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hexOf(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${m[1]}.${raw}`)));
  let diff = want.length ^ m[2]!.length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[2]!.charCodeAt(i);
  return diff === 0 ? null : "Signature does not match.";
}

export function createChecks(r2: R2, prefix: string, now: () => Date = () => new Date()) {
  const Y = `${prefix}external/upload-checks/`;
  const accountOf = async (id: string) => {
    const a = (await r2.getJson(`${prefix}uploads/${id}.json`).catch(() => null))?.accountNumber;
    return typeof a === "string" && ACCOUNT.test(a) ? a : null;
  };
  /** What hel1 needs to compare with this account's earlier videos, or null without an accountNumber. */
  async function compareFor(id: string) {
    const acct = await accountOf(id);
    if (!acct) return null;
    const keys = (await r2.list(`${Y}accounts/${acct}/`)).filter((k) => !k.endsWith(`-${id}.json`)).slice(-PAST_UPLOADS);
    const past = [];
    for (const k of keys) {
      const p = await r2.getJson(k).catch(() => null);
      if (!p?.uploadId) continue;
      past.push({ uploadId: p.uploadId, at: p.at ?? null, hashes: p.hashes ?? [], frameUrl: p.frameKey ? await r2.getUrl(p.frameKey, 6 * 3600) : null });
    }
    const frameKey = `${prefix}frames/${acct}/${id}.jpg`;
    return { accountNumber: acct, now: now().toISOString(), past, frameUpload: { key: frameKey, url: await r2.putUrl(frameKey, "image/jpeg", 6 * 3600) } };
  }
  const markers = async (id?: string) => (await r2.list(`${Y}queue/`)).filter((k) => !id || k.endsWith(`-${id}.json`));
  const idOfJob = (jobId: string) => {
    const m = /^(up_[0-9a-f]{24}):(.+)$/.exec(jobId);
    if (!m || m[2] !== CLASSIFY_STAGE) throw new HttpError(404, "No such job.");
    return m[1]!;
  };

  async function leasesOf(id: string) {
    const n = (await r2.list(`${Y}leases/${id}/`)).length;
    if (n === 0) return { n, live: false } as { n: number; live: boolean; token?: string };
    if (await r2.exists(`${Y}released/${id}/${n}.json`)) return { n, live: false };
    const lease = await r2.getJson(`${Y}leases/${id}/${n}.json`);
    const beat = await r2.getJson(`${Y}heartbeats/${id}/${n}.json`);
    const last = Math.max(lease ? Date.parse(lease.claimedAt) : 0, beat ? Date.parse(beat.at) : 0);
    return { n, live: !!lease && now().getTime() - last < LEASE_MS, token: lease?.token as string | undefined };
  }

  async function save(id: string, rec: Result) {
    if (await r2.exists(`${Y}results/${id}.json`)) return;
    await r2.putJson(`${Y}results/${id}.json`, rec);
    for (const k of await markers(id)) await r2.delete(k).catch(() => {});
  }

  async function claim() {
    for (const qkey of await markers()) {
      const marker = (await r2.getJson(qkey).catch(() => null)) as Marker | null;
      const id = marker?.uploadId;
      if (!marker || !id || !UPLOAD_ID.test(id) || (await r2.exists(`${Y}results/${id}.json`))) {
        await r2.delete(qkey).catch(() => {});
        continue;
      }
      const { n, live } = await leasesOf(id);
      if (live) continue;
      if (n >= MAX_ATTEMPTS) {
        await save(id, { uploadId: id, key: marker.key, status: "failed", classification: null, paani: null, tree: null,
          error: `The checker gave up after ${n} tries.`, model: null, checkedAt: now().toISOString() });
        continue;
      }
      const leaseToken = crypto.randomUUID();
      await r2.putJson(`${Y}leases/${id}/${n + 1}.json`, { claimedAt: now().toISOString(), token: leaseToken });
      const jobId = `${id}:${CLASSIFY_STAGE}`;
      const ext = (marker.key.split(".").pop() ?? "").toLowerCase();
      return {
        jobId, leaseToken, attempt: n + 1, leaseUntil: new Date(now().getTime() + LEASE_MS).toISOString(),
        request: {
          contractVersion: "1", jobId, kind: "classify",
          evidence: [{ role: "video", url: await r2.getUrl(marker.key, 6 * 3600), sha256: null, bytes: marker.bytes ?? null,
            mime: ext === "mov" ? "video/quicktime" : ext === "3gp" ? "video/3gpp" : "video/mp4" }],
          task: { classes: ["tree", "paani"], recitation: { textId: "paani-baawni", textVersion: "1" },
            compare: await compareFor(id) },
          history: [],
        },
      };
    }
    return null;
  }

  async function heartbeat(jobId: string, leaseToken: string) {
    const id = idOfJob(jobId);
    const lease = await leasesOf(id);
    if (!lease.live || lease.token !== leaseToken) throw new HttpError(409, "This lease has expired or belongs to another worker.");
    await r2.putJson(`${Y}heartbeats/${id}/${lease.n}.json`, { at: now().toISOString() });
    return { jobId, leaseUntil: new Date(now().getTime() + LEASE_MS).toISOString() };
  }

  async function finish(jobId: string, leaseToken: string, result: any) {
    const id = idOfJob(jobId);
    if (result?.jobId !== jobId) throw new HttpError(400, "result.jobId does not match the path.");
    if (await r2.exists(`${Y}results/${id}.json`)) return { jobId, status: "done", duplicate: true };
    const { n, live, token } = await leasesOf(id);
    if (n === 0 || !live || token !== leaseToken) throw new HttpError(409, "This lease has expired or belongs to another worker.");
    const mk = (await markers(id))[0];
    const key = mk ? ((await r2.getJson(mk)) as Marker | null)?.key ?? "" : "";
    const model = result.model ? `${result.model.id}@${result.model.version}` : null;
    if (result.status === "retryable_error") {
      await r2.putJson(`${Y}released/${id}/${n}.json`, { error: result.error ?? null, at: now().toISOString() });
      return { jobId, status: "requeued", duplicate: false };
    }
    const rec = result.status === "completed"
      ? { uploadId: id, key, status: "done", ...classify(result), error: null, model, checkedAt: now().toISOString() }
      : { uploadId: id, key, status: "failed", classification: null, paani: null, tree: null,
          error: `${result.error?.code}: ${result.error?.message}`.slice(0, 1000), model, checkedAt: now().toISOString() };
    await save(id, rec);
    // Remember this video's fingerprint (and its frame, if hel1 stored one) for the account's next uploads.
    const t = result.result?.metrics?.tree;
    const acct = result.status === "completed" && Array.isArray(t?.hashes) && t.hashes.length ? await accountOf(id) : null;
    if (acct) {
      const when = now().toISOString().replace(/[-:.TZ]/g, "").slice(0, 17);
      await r2.putJson(`${Y}accounts/${acct}/${when}-${id}.json`, { uploadId: id, hashes: t.hashes.slice(0, 8),
        frameKey: t.frameUploaded ? `${prefix}frames/${acct}/${id}.jpg` : null, at: now().toISOString() });
    }
    return { jobId, status: "done", duplicate: false };
  }

  async function status(id: string, isOwnUpload: (id: string) => Promise<boolean>) {
    if (!UPLOAD_ID.test(id)) throw new HttpError(404, "No such upload.");
    const result = await r2.getJson(`${Y}results/${id}.json`);
    if (result) return { uploadId: id, state: "done", result };
    if (!(await isOwnUpload(id))) throw new HttpError(404, "No such upload.");
    const { live } = await leasesOf(id);
    return { uploadId: id, state: live ? "checking" : "queued", result: null };
  }

  return { claim, heartbeat, finish, status };
}
