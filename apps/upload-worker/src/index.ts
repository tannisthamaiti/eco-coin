import { checkSignature, createChecks, HttpError } from "./checks";
import { presignPut, R2 } from "./sign";

/**
 * Presigned uploads as a Cloudflare Worker (Tannistha, 2026-11-26), at
 * workers.dev (later upload.barterwater.observer). The file bytes never pass through here: the
 * browser PUTs them straight to R2 on the presigned URL.
 *
 *   POST /v1/uploads/presign            form field mime, optional accountNumber -> 201 { uploadId, url, method, headers, expiresAt, maxBytes }
 *   POST /v1/uploads/presign/account    form fields mime, accountNumber -> the same, plus accountNumber; the
 *                                       file goes to videos/<accountNumber>/<date>/; the number is also kept on
 *                                       the upload record and returned by /complete and /check
 *   PUT  <url>                          the file, with the headers given (straight to R2)
 *   POST /v1/uploads/{uploadId}/complete                 -> UploadInfo (ready), or 400 and the object is deleted
 *   GET  /v1/uploads/{uploadId}/check                    -> tree / Paani check: queued | checking | done (+ result)
 *   POST /ml/v1/jobs/claim | /ml/v1/jobs/{jobId}/heartbeat | /ml/v1/jobs/{jobId}/result   hel1 worker, signed (checks.ts)
 *   GET  /health
 *
 * queue(): R2 event notifications for barterwater-videos (object-create under <prefix>videos/)
 * arrive on the Queue ecocoin-video-landed. Each new video gets a classify marker,
 * <prefix>external/upload-checks/queue/<when>-<uploadId>.json, which the Hetzner worker claims
 * through the verifier (apps/api/src/modules/verifier/upload-checks.ts): tree or Paani.
 *
 * Same behaviour, record (<prefix>uploads/<id>.json) and object keys as apps/upload-service,
 * so the verifier trial reads these uploads unchanged.
 */
export interface Env {
  /** Optional Workers rate limiting binding (per IP). */
  RL?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  BUCKET_NAME: string;
  VERIFIER_PREFIX: string;
  DEMO_UPLOADS_PER_HOUR: string;
  ALLOWED_ORIGINS: string;
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  /** Same value as ML_WORKER_SECRET in the hel1 worker's .env; signs the /ml/v1/jobs calls. */
  ML_WORKER_SECRET?: string;
}

const MB = 1024 * 1024;
export const LIMITS = { photo: 5 * MB, video: 200 * MB } as const;
export const MIME: Record<string, { kind: "photo" | "video"; ext: string }> = {
  "image/jpeg": { kind: "photo", ext: "jpg" },
  "image/png": { kind: "photo", ext: "png" },
  "image/webp": { kind: "photo", ext: "webp" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/quicktime": { kind: "video", ext: "mov" },
  "video/3gpp": { kind: "video", ext: "3gp" },
};
const DEMO_USER = "demo";
const UPLOAD_ID = /^up_[0-9a-f]{24}$/;
const URL_SECONDS = 3600;
/** Letters, digits, - and _, up to 64. Not part of the R2 key, so keys stay as they were. */
const ACCOUNT_NUMBER = /^[A-Za-z0-9_-]{1,64}$/;

type UploadRecord = {
  uploadId: string; owner: string; kind: "photo" | "video"; mime: string; bytes: number; sha256: string;
  key: string; status: "pending" | "ready"; createdAt: string;
  /** Only on uploads presigned through /v1/uploads/presign/account. */
  accountNumber?: string;
};

class Fail extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const prefixOf = (env: Env) => {
  const p = (env.VERIFIER_PREFIX ?? "verifier/").replace(/^\/+/, "");
  return p === "" || p.endsWith("/") ? p : `${p}/`;
};
/** R2 over its S3 API with the signing keys (needed for presigning anyway). */
const r2 = (env: Env) => new R2({ accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY }, env.BUCKET_NAME);
const hasKeys = (env: Env) => Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY);
const getJson = (env: Env, key: string) => r2(env).getJson(key);
const putJson = (env: Env, key: string, v: unknown) => r2(env).putJson(key, v);

function uploadInfo(r: UploadRecord) {
  return { uploadId: r.uploadId, kind: r.kind, status: r.status, mime: r.mime, bytes: r.bytes, sha256: r.sha256,
    probe: null, rejectReason: null, ...(r.accountNumber ? { accountNumber: r.accountNumber } : {}) };
}

/** Same hourly counter as the trial's and the Node service's, so the demo cap covers all of them. */
async function takeDemoSlot(env: Env, prefix: string, now: Date) {
  const cap = Number(env.DEMO_UPLOADS_PER_HOUR ?? 30);
  const key = `${prefix}ratelimit/demo-uploads/${now.toISOString().slice(0, 13)}.json`;
  const used = Number((await getJson(env, key))?.n) || 0;
  if (used >= cap) throw new Fail(429, `The demo has used its ${cap} uploads for this hour. Try again later.`);
  await putJson(env, key, { n: used + 1 });
}

async function readFields(req: Request): Promise<Record<string, string>> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 16 * 1024) throw new Fail(400, "Send only the mime (and accountNumber) fields here; PUT the file to the URL in the reply.");
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (type.startsWith("application/json")) {
    try { return await req.json(); } catch { throw new Fail(400, "The body is not JSON."); }
  }
  if (!type.startsWith("multipart/form-data") && !type.startsWith("application/x-www-form-urlencoded")) {
    throw new Fail(422, "Send form data with one field, mime.");
  }
  const form = await req.formData().catch(() => { throw new Fail(400, "The body is not valid form data."); });
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v.trim();
  return out;
}

async function presign(req: Request, env: Env, now: Date, withAccount = false) {
  const fields = await readFields(req);
  // accountNumber is optional on /presign and required on /presign/account; when given, the file goes under it.
  const accountNumber = String(fields.accountNumber ?? "").trim() || undefined;
  if (withAccount && !accountNumber) throw new Fail(422, "accountNumber: Field required");
  if (accountNumber && !ACCOUNT_NUMBER.test(accountNumber)) throw new Fail(400, "accountNumber must be 1 to 64 letters, digits, - or _.");
  const mime = String(fields.mime ?? "").split(";")[0]!.trim().toLowerCase();
  if (!mime) throw new Fail(422, "mime: Field required");
  const t = MIME[mime];
  if (!t) throw new Fail(400, `mime must be one of ${Object.keys(MIME).join(", ")}`);
  const prefix = prefixOf(env);
  await takeDemoSlot(env, prefix, now);
  const rand = crypto.getRandomValues(new Uint8Array(12));
  const uploadId = `up_${[...rand].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  const folder = t.kind === "video" ? "videos" : "photos";
  const key = `${prefix}${folder}/${accountNumber ?? DEMO_USER}/${now.toISOString().slice(0, 10)}/${uploadId}.${t.ext}`;
  const rec: UploadRecord = { uploadId, owner: DEMO_USER, kind: t.kind, mime, bytes: 0, sha256: "", key,
    status: "pending", createdAt: now.toISOString(), ...(accountNumber ? { accountNumber } : {}) };
  await putJson(env, `${prefix}uploads/${uploadId}.json`, rec);
  const url = await presignPut({
    accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucket: env.BUCKET_NAME, key, contentType: mime, expiresIn: URL_SECONDS, now,
  });
  return {
    uploadId, ...(accountNumber ? { accountNumber } : {}), kind: t.kind, status: "pending" as const, method: "PUT" as const, url,
    headers: { "Content-Type": mime }, maxBytes: LIMITS[t.kind],
    expiresAt: new Date(now.getTime() + URL_SECONDS * 1000).toISOString(),
  };
}

async function complete(id: string, env: Env): Promise<UploadRecord> {
  if (!UPLOAD_ID.test(id)) throw new Fail(404, "No such upload.");
  const recKey = `${prefixOf(env)}uploads/${id}.json`;
  const rec = (await getJson(env, recKey)) as UploadRecord | null;
  if (!rec || rec.owner !== DEMO_USER) throw new Fail(404, "No such upload.");
  if (rec.status === "ready") return rec;
  const head = await r2(env).head(rec.key);
  if (!head) throw new Fail(409, "The file is not there yet. PUT it to the presigned URL first.");
  const limit = LIMITS[rec.kind];
  if (head.size === 0 || head.size > limit) {
    await r2(env).delete(rec.key).catch(() => {});
    throw new Fail(400, head.size === 0 ? "file is empty" : `${rec.kind} is over ${limit / MB} MB; it was deleted. Ask for a new URL.`);
  }
  const obj = await r2(env).get(rec.key);
  if (!obj?.body) throw new Fail(409, "The file is not there yet. PUT it to the presigned URL first.");
  const digest = new crypto.DigestStream("SHA-256");
  await obj.body.pipeTo(digest);
  const sha256 = [...new Uint8Array(await digest.digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const ready: UploadRecord = { ...rec, bytes: head.size, sha256, status: "ready" };
  await putJson(env, recKey, ready);
  return ready;
}

const checks = (env: Env) => createChecks(r2(env), prefixOf(env));
const recordOf = async (env: Env, id: string) =>
  UPLOAD_ID.test(id) ? ((await getJson(env, `${prefixOf(env)}uploads/${id}.json`)) as UploadRecord | null) : null;

const json = (status: number, body: unknown, extra: Headers) => {
  extra.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: extra });
};

/** One R2 event notification (Cloudflare's message body). */
export type R2Event = {
  account?: string; bucket?: string; action?: string; eventTime?: string;
  object?: { key?: string; size?: number; eTag?: string };
};
type QueueMessage<T> = { body: T; ack(): void; retry(): void };

/**
 * The classify marker for one R2 event, or null when it is not a new video of ours. Only
 * /v1/uploads videos (up_<24 hex>) are taken, so the front end can poll by its uploadId.
 */
export function markerFor(ev: R2Event, prefix: string, now: Date): { key: string; body: Record<string, unknown> } | null {
  const key = ev?.object?.key ?? "";
  if (!["PutObject", "CompleteMultipartUpload", "CopyObject"].includes(ev?.action ?? "")) return null;
  if (!key.startsWith(`${prefix}videos/`) || key.includes("..")) return null;
  const uploadId = key.slice(key.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
  if (!UPLOAD_ID.test(uploadId)) return null;
  const at = ev.eventTime && !Number.isNaN(Date.parse(ev.eventTime)) ? new Date(ev.eventTime) : now;
  const when = at.toISOString().replace(/[-:.TZ]/g, "").slice(0, 17);
  return {
    key: `${prefix}external/upload-checks/queue/${when}-${uploadId}.json`,
    body: { uploadId, key, bytes: ev.object?.size ?? null, at: at.toISOString() },
  };
}

export default {
  async queue(batch: { messages: QueueMessage<R2Event>[] }, env: Env): Promise<void> {
    const prefix = prefixOf(env);
    for (const msg of batch.messages) {
      try {
        const m = markerFor(msg.body, prefix, new Date());
        if (m) {
          await putJson(env, m.key, m.body);
          console.log(`[landed] ${m.body.uploadId} queued for the tree/Paani check`);
        }
        msg.ack();
      } catch (err: any) {
        console.error("[landed]", err?.stack ?? err);
        msg.retry();
      }
    }
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const h = new Headers();
    const origin = req.headers.get("origin") ?? "";
    const origins = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (origins.includes(origin)) {
      h.set("access-control-allow-origin", origin);
      h.set("vary", "Origin");
      h.set("access-control-allow-methods", "GET, POST, OPTIONS");
      h.set("access-control-allow-headers", "content-type");
      h.set("access-control-max-age", "600");
    }
    const path = new URL(req.url).pathname.replace(/\/+$/, "");
    try {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
      if (path === "/health" && req.method === "GET") {
        const keys = hasKeys(env);
        const listed = keys
          ? await r2(env).any(`${prefixOf(env)}uploads/`).catch((e) => { console.error("[health]", String(e)); return null; })
          : null;
        const ok = keys && listed !== null;
        return json(ok ? 200 : 503, { ok, bucket: env.BUCKET_NAME, prefix: prefixOf(env), signingKeys: keys,
          verifierRecordsFound: listed }, h);
      }
      if (req.method === "POST" && env.RL) {
        const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
        if (!(await env.RL.limit({ key: ip })).success) throw new Fail(429, "Too many requests. Slow down and try again in a minute.");
      }
      if (req.method === "POST" && !hasKeys(env)) throw new Fail(503, "R2 signing keys are not set.");
      if (path === "/v1/uploads/presign" && req.method === "POST") {
        return json(201, { success: true, data: await presign(req, env, new Date()) }, h);
      }
      if (path === "/v1/uploads/presign/account" && req.method === "POST") {
        return json(201, { success: true, data: await presign(req, env, new Date(), true) }, h);
      }
      const check = path.match(/^\/v1\/uploads\/([^/]+)\/check$/);
      if (check && req.method === "GET") {
        h.set("cache-control", "no-store");
        const rec = await recordOf(env, check[1]!);
        const data = await checks(env).status(check[1]!, async () => rec?.owner === DEMO_USER);
        return json(200, { success: true, data: rec?.accountNumber ? { ...data, accountNumber: rec.accountNumber } : data }, h);
      }
      const ml = path.match(/^\/ml\/v1\/jobs\/(?:claim|([^/]+)\/(heartbeat|result))$/);
      if (ml && req.method === "POST") {
        const raw = await req.text();
        const bad = await checkSignature(req.headers.get("x-tapatap-signature"), raw, env.ML_WORKER_SECRET ?? "");
        if (bad) throw new Fail(401, bad);
        let body: any;
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new Fail(400, "The body is not JSON."); }
        const c = checks(env);
        if (!ml[1]) {
          const kinds: unknown[] = Array.isArray(body.kinds) ? body.kinds : [];
          const job = kinds.includes("classify") ? await c.claim() : null;
          return job ? json(200, { success: true, data: { jobs: [job] } }, h) : new Response(null, { status: 204, headers: h });
        }
        const jobId = decodeURIComponent(ml[1]);
        if (typeof body.leaseToken !== "string") throw new Fail(422, "leaseToken: Field required");
        const data = ml[2] === "heartbeat" ? await c.heartbeat(jobId, body.leaseToken) : await c.finish(jobId, body.leaseToken, body.result);
        return json(200, { success: true, data }, h);
      }
      const done = path.match(/^\/v1\/uploads\/([^/]+)\/complete$/);
      if (done && req.method === "POST") {
        const rec = await complete(done[1]!, env);
        console.log(`[upload] ${rec.uploadId} completed ${rec.kind} ${rec.bytes} bytes`);
        return json(200, { success: true, data: uploadInfo(rec) }, h);
      }
      if (path === "/v1/uploads" && req.method === "POST") {
        throw new Fail(410, "Files are not sent here. POST /v1/uploads/presign with mime, PUT the file to the URL, then POST /v1/uploads/{uploadId}/complete.");
      }
      throw new Fail(404, "No such route.");
    } catch (err: any) {
      const status = err instanceof Fail || err instanceof HttpError ? err.status : 500;
      if (status >= 500) console.error("[upload]", err?.stack ?? err);
      return json(status, { statusCode: status, success: false,
        message: status >= 500 && !(err instanceof Fail || err instanceof HttpError) ? "Something went wrong." : err.message }, h);
    }
  },
};
