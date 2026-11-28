import crypto from "crypto";
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { SaveEventSchema, SubmissionEnvelopeSchema, type VerifierSubmissionStatus } from "@repo/shared";
import { z } from "zod";
import { verifierPrefix, verifierR2FromEnv } from "../../../api/src/modules/verifier/verifier.store.js";
import { readSession } from "../auth.js";
import { TEMPLATE, body, query, send, setup, takeCheckSlot, uploadChecksSetup, type Req, type Res } from "../common.js";

/**
 * The phone and mini-app routes of the ML verifier contract v1 (apps/verifier-contract),
 * on the real verifier. vercel.json maps them here (?r= names the route):
 *
 *   POST /v1/uploads  (form fields)                    r=create     -> 201 UploadPlan
 *   POST /v1/uploads/:uploadId/complete                r=complete   -> UploadInfo (ready)
 *   GET  /v1/uploads/:uploadId                         r=get        -> UploadInfo, fresh URLs for missing parts
 *   GET  /v1/uploads/:uploadId/check                   r=check      -> tree / Paani check: queued | checking | done (+ result)
 *   POST /v1/verifier/:template/:version/submissions   r=submit     -> 202 Status
 *   GET  /v1/verifier/:template/:version/events/:eventId/submissions/:participationId/:seqNum   r=status
 *   GET  /v1/verifier/:template/:version/events/:eventId/options       r=options    -> the published options
 *   PUT  /v1/verifier/:template/:version/events/:eventId               r=event      -> save the draft
 *   POST /v1/verifier/:template/:version/events/:eventId/publish       r=publish    -> publish and lock
 *
 * Saving and publishing are open too (Tannistha, 2026-11-24): the front end handles login.
 *
 * No login is needed (Tannistha, 2026-11-24): without the trial's session cookie a request
 * runs as the shared "demo" user, limited to DEMO_UPLOADS_PER_HOUR uploads and the trial's
 * hourly check limit. A logged-in session still uses its own folder. Replies are { success, data }; errors are
 * { statusCode, success: false, message }. Trial limits: the template is always
 * tree_plantation (its events hold both tree and Paani options), the file is complete at
 * "complete" (no separate finalize step, so the phone's sha256 is stored, not rechecked),
 * and the storage key stays under the user's folder, which the recital queue needs.
 */
const MB = 1024 * 1024;
const PART_SIZE = 10 * MB;
const LIMITS = { photo: 5 * MB, video: 200 * MB } as const;
const MIME: Record<string, Record<string, string>> = {
  photo: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" },
  video: { "video/mp4": "mp4", "video/quicktime": "mov", "video/3gpp": "3gp" },
};
const UPLOAD_ID = /^up_[A-Za-z0-9]{8,40}$/;
const DEMO_USER = "demo";
const DEMO_UPLOADS_PER_HOUR = Number(process.env.DEMO_UPLOADS_PER_HOUR ?? 30);

type UploadRecord = {
  uploadId: string; owner: string; kind: "photo" | "video"; mime: string; bytes: number; sha256: string;
  key: string; r2UploadId?: string; status: "pending" | "ready"; createdAt: string; partCount?: number;
};

class Fail extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

const UploadCreateSchema = z.object({
  kind: z.enum(["photo", "video"]),
  mime: z.string().max(40),
  bytes: z.coerce.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, "sha256 must be 64 lowercase hex characters"),
});

const SubmitSchema = z.object({
  meta: z.object({
    eventId: z.string(), activityVersion: z.string(), participationId: z.string(),
    seqNum: z.number().int().min(1), optionId: z.string(),
  }),
  data: z.object({
    photoUploadIds: z.array(z.string().regex(UPLOAD_ID)).max(3).default([]),
    videoUploadId: z.string().regex(UPLOAD_ID).optional(),
    plantedOn: z.string().max(20).optional(),
    location: z.object({ lat: z.number(), lng: z.number(), accuracyM: z.number().optional() }).optional(),
    notes: z.string().max(500).optional(),
  }).strict(),
});

/**
 * POST /v1/uploads takes form fields (multipart/form-data or urlencoded), as in contract v1
 * (Tannistha, 2026-11-26). A JSON body is still read, so phones built before the change keep working.
 */
async function formFields(req: Req): Promise<Record<string, unknown>> {
  const type = String(req.headers?.["content-type"] ?? "").toLowerCase();
  if (!type.startsWith("multipart/form-data") && !type.startsWith("application/x-www-form-urlencoded")) return body(req);
  let raw: Buffer;
  if (Buffer.isBuffer(req.body)) raw = req.body;
  else if (typeof req.body === "string") raw = Buffer.from(req.body);
  else if (req.body && typeof req.body === "object") return req.body as Record<string, unknown>; // urlencoded, already parsed by Vercel
  else {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    raw = Buffer.concat(chunks);
  }
  if (raw.length > 64 * 1024) throw new Fail(400, "Send only the form fields here; PUT the file to the URLs in the reply.");
  const form = await new Request("http://x/", { method: "POST", headers: { "content-type": type }, body: new Uint8Array(raw) }).formData()
    .catch(() => { throw new Fail(400, "The body is not valid form data."); });
  const out: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v.trim();
  return out;
}

const ok = (res: Res, status: number, data: unknown) => send(res, status, { success: true, data });

export default async function v1(req: Req, res: Res) {
  try {
    const session = readSession(req);
    const user = session?.u ?? DEMO_USER;
    const role = session?.role ?? "user";
    const r = query(req, "r");
    if (r === "create" && req.method === "POST") return ok(res, 201, await createUpload(user, UploadCreateSchema.parse(await formFields(req))));
    if (r === "complete" && req.method === "POST") return ok(res, 200, await completeUpload(user, query(req, "id"), await body(req)));
    if (r === "check" && req.method === "GET") return ok(res, 200, await uploadChecksSetup().status(query(req, "id")));
    if (r === "get" && req.method === "GET") return ok(res, 200, await uploadInfo(await recordOf(user, query(req, "id"))));
    if (r === "submit" && req.method === "POST") return await submit(req, res, user, role);
    if (r === "events" && req.method === "GET") return ok(res, 200, await listForLive());
    if (r === "status" && req.method === "GET") return ok(res, 200, await statusOf(user));
    if (r === "options" && req.method === "GET") return ok(res, 200, await setup().verifier.options(eventTemplate(), query(req, "version"), query(req, "eventId")));
    if (r === "event" && req.method === "PUT") {
      const dto = SaveEventSchema.parse(await body(req));
      return ok(res, 200, await setup().verifier.saveEvent(eventTemplate(), query(req, "version"), query(req, "eventId"), dto));
    }
    if (r === "publish" && req.method === "POST") {
      return ok(res, 200, await setup().verifier.publishEvent(eventTemplate(), query(req, "version"), query(req, "eventId")));
    }
    throw new Fail(404, "No such route.");

    function eventTemplate() {
      if (query(req, "template") !== TEMPLATE) throw new Fail(404, `Use template ${TEMPLATE}.`);
      return TEMPLATE;
    }

    /** Not in the contract: the published events and their options, for the /live test page. */
    async function listForLive() {
      const { verifier } = setup();
      const version = query(req, "version") || "v2";
      const events = await verifier.listEvents(TEMPLATE, version, false);
      return { version, events };
    }

    async function statusOf(u: string) {
      const template = query(req, "template");
      if (template !== TEMPLATE) throw new Fail(404, `Use template ${TEMPLATE}.`);
      const { verifier } = setup();
      const ids = [query(req, "eventId"), query(req, "participationId"), Number(query(req, "seqNum"))] as const;
      const s = await verifier.status(u, TEMPLATE, query(req, "version"), ids[0], ids[1], ids[2]);
      if (s.status === "checking") await verifier.idle();
      const metrics = await verifier.recitalMetrics(u, TEMPLATE, ids[0], ids[1], ids[2]);
      return v1Status(s, metrics);
    }
  } catch (err: any) {
    if (err instanceof SyntaxError) return fail(res, 400, "The body is not JSON.");
    if (err?.name === "ZodError" && Array.isArray(err.issues)) {
      return fail(res, 422, err.issues.map((i: any) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ").slice(0, 500));
    }
    const status = err?.statusCode ?? 500;
    if (status >= 500) console.error("[v1]", err);
    return fail(res, status, status >= 500 ? "Something went wrong." : err.message);
  }
}

function fail(res: Res, statusCode: number, message: string) {
  send(res, statusCode, { statusCode, success: false, message });
}

function r2() {
  const r = verifierR2FromEnv();
  if (!r) throw new Fail(503, "R2 is not set up for the trial.");
  return r;
}

const recordKey = (id: string) => `uploads/${id}.json`;

async function recordOf(user: string, id: string): Promise<UploadRecord> {
  if (!UPLOAD_ID.test(id)) throw new Fail(404, "No such upload.");
  const { store } = setup();
  const text = await store.getText(recordKey(id));
  const rec = text ? (JSON.parse(text) as UploadRecord) : null;
  if (!rec || rec.owner !== user) throw new Fail(404, "No such upload.");
  return rec;
}

async function partUrls(rec: UploadRecord, numbers: number[]) {
  const { client, bucket } = r2();
  return Promise.all(numbers.map((n) =>
    getSignedUrl(client, new UploadPartCommand({ Bucket: bucket, Key: rec.key, UploadId: rec.r2UploadId, PartNumber: n }), { expiresIn: 3600 })
      .then((url) => ({ partNumber: n, url }))));
}

async function createUpload(user: string, b: z.infer<typeof UploadCreateSchema>) {
  const ext = MIME[b.kind]![b.mime];
  if (!ext) throw new Fail(400, `${b.kind} must be one of ${Object.keys(MIME[b.kind]!).join(", ")}`);
  if (b.bytes > LIMITS[b.kind]) throw new Fail(400, `${b.kind} is over ${LIMITS[b.kind] / MB} MB`);
  const { client, bucket } = r2();
  const { store } = setup();
  if (user === DEMO_USER) {
    const key = `ratelimit/demo-uploads/${new Date().toISOString().slice(0, 13)}.json`;
    const used = Number(JSON.parse((await store.getText(key)) ?? '{"n":0}').n) || 0;
    if (used >= DEMO_UPLOADS_PER_HOUR) throw new Fail(429, `The demo has used its ${DEMO_UPLOADS_PER_HOUR} uploads for this hour. Try again later.`);
    await store.put(key, JSON.stringify({ n: used + 1 }));
  }
  const uploadId = `up_${crypto.randomBytes(12).toString("hex")}`;
  const folder = b.kind === "video" ? "videos" : "photos";
  const key = `${verifierPrefix()}${folder}/${user}/${new Date().toISOString().slice(0, 10)}/${uploadId}.${ext}`;
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  const rec: UploadRecord = { uploadId, owner: user, kind: b.kind, mime: b.mime, bytes: b.bytes, sha256: b.sha256, key,
    status: "pending", createdAt: new Date().toISOString() };
  if (b.kind === "photo") {
    await store.put(recordKey(uploadId), JSON.stringify(rec));
    const url = await getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: b.mime, ContentLength: b.bytes }), { expiresIn: 3600 });
    return { uploadId, kind: "photo", status: "pending", expiresAt, put: { url, method: "PUT", headers: { "Content-Type": b.mime, "Content-Length": String(b.bytes) } }, multipart: null };
  }
  const { UploadId } = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: b.mime }));
  rec.r2UploadId = UploadId;
  rec.partCount = Math.ceil(b.bytes / PART_SIZE);
  await store.put(recordKey(uploadId), JSON.stringify(rec));
  const parts = await partUrls(rec, Array.from({ length: rec.partCount }, (_, i) => i + 1));
  return { uploadId, kind: "video", status: "pending", expiresAt, put: null, multipart: { partSize: PART_SIZE, partCount: rec.partCount, parts } };
}

async function completeUpload(user: string, id: string, b: any) {
  const rec = await recordOf(user, id);
  if (rec.status === "ready") return uploadInfo(rec);
  const { client, bucket } = r2();
  if (rec.kind === "video") {
    const parts: { partNumber: number; etag: string }[] = Array.isArray(b?.parts) ? b.parts : [];
    const numbers = parts.map((p) => p?.partNumber).sort((x, y) => x - y);
    const okParts = parts.every((p) => Number.isInteger(p?.partNumber) && typeof p?.etag === "string" && p.etag)
      && numbers.length === rec.partCount && numbers.every((n, i) => n === i + 1);
    if (!okParts) throw new Fail(400, `Send all ${rec.partCount} parts, numbered 1..${rec.partCount}, each with its ETag.`);
    await client.send(new CompleteMultipartUploadCommand({
      Bucket: bucket, Key: rec.key, UploadId: rec.r2UploadId,
      MultipartUpload: { Parts: [...parts].sort((x, y) => x.partNumber - y.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
    }));
  }
  rec.status = "ready";
  await setup().store.put(recordKey(rec.uploadId), JSON.stringify(rec));
  return uploadInfo(rec);
}

async function uploadInfo(rec: UploadRecord) {
  let missingParts: { partNumber: number; url: string }[] = [];
  if (rec.status === "pending" && rec.kind === "video" && rec.r2UploadId) {
    const { client, bucket } = r2();
    const listed = await client.send(new ListPartsCommand({ Bucket: bucket, Key: rec.key, UploadId: rec.r2UploadId })).catch(() => null);
    const have = new Set((listed?.Parts ?? []).map((p) => p.PartNumber));
    const missing = Array.from({ length: rec.partCount ?? 0 }, (_, i) => i + 1).filter((n) => !have.has(n));
    missingParts = await partUrls(rec, missing);
  }
  return { uploadId: rec.uploadId, kind: rec.kind, status: rec.status, mime: rec.mime, bytes: rec.bytes, sha256: rec.sha256,
    probe: null, rejectReason: null, missingParts, expiresAt: missingParts.length ? new Date(Date.now() + 3600_000).toISOString() : null };
}

async function submit(req: Req, res: Res, user: string, role: Parameters<typeof takeCheckSlot>[2]) {
  if (query(req, "template") !== TEMPLATE) throw new Fail(404, `Use template ${TEMPLATE}.`);
  const version = query(req, "version");
  const sub = SubmitSchema.parse(await body(req));
  if (!sub.data.photoUploadIds.length && !sub.data.videoUploadId) throw new Fail(422, "data: send photoUploadIds or videoUploadId");
  const { verifier, store } = setup();
  const option = (await verifier.options(TEMPLATE, version, sub.meta.eventId)).find((o) => o.id === sub.meta.optionId);
  if (!option) throw new Fail(404, "No such option in this event.");

  const base = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  const urlOf = async (id: string, kind: "photo" | "video") => {
    const rec = await recordOf(user, id);
    if (rec.kind !== kind) throw new Fail(400, `${id} is not a ${kind} upload.`);
    if (rec.status !== "ready") throw new Fail(409, `Upload ${id} is not finished yet.`);
    return `${base}/${rec.key}`;
  };
  const envelope = SubmissionEnvelopeSchema.parse({
    meta: sub.meta,
    data: {
      ...(sub.data.photoUploadIds.length ? { photoUrls: await Promise.all(sub.data.photoUploadIds.map((id) => urlOf(id, "photo"))) } : {}),
      ...(sub.data.videoUploadId ? { videoUrl: await urlOf(sub.data.videoUploadId, "video") } : {}),
      ...(sub.data.plantedOn ? { plantedOn: sub.data.plantedOn } : {}),
      ...(sub.data.location ? { location: { lat: sub.data.location.lat, lng: sub.data.location.lng } } : {}),
      ...(sub.data.notes ? { notes: sub.data.notes } : {}),
    },
  });
  const ids = [sub.meta.eventId, sub.meta.participationId, sub.meta.seqNum] as const;
  const existing = await verifier.status(user, TEMPLATE, version, ...ids).catch(() => null);
  if (!existing) await takeCheckSlot(store, user, role);
  const first = await verifier.submit(user, TEMPLATE, version, envelope);
  await verifier.idle(); // photo checks finish here; recitals wait for the Hetzner worker
  const s = await verifier.status(user, TEMPLATE, version, ...ids);
  const kind = option.check === "recitation" ? "recitation" : sub.data.photoUploadIds.length ? "image_assess" : "video_assess";
  ok(res, first.created ? 202 : 200, { ...v1Status(s, await verifier.recitalMetrics(user, TEMPLATE, ...ids)), checkKind: kind });
}

/** The stored verdict in the v1 result envelope. Reason codes are inferred; the stored text is kept. */
function v1Status(s: VerifierSubmissionStatus, metrics: Record<string, unknown> | null) {
  const v = s.verdict;
  const recital = metrics?.kind === "recitation";
  const base = { status: s.status, submittedAt: s.submittedAt, checkKind: recital ? "recitation" : "image_assess" };
  if (!v) return { ...base, result: null };
  const heard = Number(metrics?.stanzasHeard ?? 0);
  const code = v.result === "PASS" ? (recital ? "RECITAL_OK" : "COUNT_OK")
    : v.model === "none" ? "CHECK_FAILED"
    : recital ? (heard === 0 ? "NO_SPEECH" : metrics?.inOrder === false ? "OUT_OF_ORDER" : "LOW_COVERAGE")
    : v.result === "FAIL" ? "NO_PLANT_DETECTED" : "CHECK_FAILED";
  const [id, version] = String(v.model || "none").split("@");
  return {
    ...base,
    result: {
      outcome: v.result,
      score: v.score,
      reasons: v.reasons.slice(0, 5).map((text) => ({ code, text: { en: text, hi: "" } })),
      metrics: recital ? metrics : { kind: "image_assess", count: v.count ?? null, perImage: [] },
      flags: [],
      model: { id, version: version ?? "" },
      rawOutputSha256: v.rawOutputSha256 || null,
      checkedAt: v.checkedAt,
    },
  };
}
