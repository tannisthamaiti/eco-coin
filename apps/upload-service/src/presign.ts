import crypto from "crypto";
import type { IncomingMessage } from "http";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { DEMO_USER, Fail, getJson, LIMITS, MB, MIME, putJson, takeDemoSlot, type Deps, type UploadRecord } from "./upload.js";

/**
 * Presigned uploads (Tannistha, 2026-11-26), for callers that PUT the bytes straight to R2:
 *
 *   POST /v1/uploads/presign          form field mime        -> 201 { uploadId, url, method, headers, expiresAt }
 *   PUT  <url>                        the file, with the headers given
 *   POST /v1/uploads/{uploadId}/complete                     -> UploadInfo (ready), or 400 and the object is deleted
 *
 * R2 cannot cap the size of a presigned PUT, so complete checks it: it reads the object's
 * size, deletes it when over the limit, and streams it once to compute the sha256.
 * The record is the same uploads/<id>.json the verifier trial reads ("pending" until complete).
 */
const UPLOAD_ID = /^up_[0-9a-f]{24}$/;
const URL_SECONDS = 3600;

async function smallForm(req: IncomingMessage): Promise<Record<string, string>> {
  // Keep the original case: the multipart boundary is case-sensitive.
  const rawType = String(req.headers["content-type"] ?? "");
  const type = rawType.toLowerCase();
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > 16 * 1024) throw new Fail(400, "Send only the mime field here; PUT the file to the URL in the reply.");
    chunks.push(c as Buffer);
  }
  const raw = Buffer.concat(chunks);
  if (type.startsWith("application/json")) {
    try { return JSON.parse(raw.toString("utf-8") || "{}"); } catch { throw new Fail(400, "The body is not JSON."); }
  }
  if (!type.startsWith("multipart/form-data") && !type.startsWith("application/x-www-form-urlencoded")) {
    throw new Fail(422, "Send form data with one field, mime.");
  }
  const form = await new Request("http://x/", { method: "POST", headers: { "content-type": rawType }, body: new Uint8Array(raw) })
    .formData().catch(() => { throw new Fail(400, "The body is not valid form data."); });
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v.trim();
  return out;
}

export async function presign(req: IncomingMessage, d: Deps) {
  const fields = await smallForm(req);
  const mime = String(fields.mime ?? "").split(";")[0]!.trim().toLowerCase();
  if (!mime) throw new Fail(422, "mime: Field required");
  const t = MIME[mime];
  if (!t) throw new Fail(400, `mime must be one of ${Object.keys(MIME).join(", ")}`);
  const now = (d.now ?? (() => new Date()))();
  const user = DEMO_USER;
  await takeDemoSlot(d, now);
  const uploadId = `up_${crypto.randomBytes(12).toString("hex")}`;
  const folder = t.kind === "video" ? "videos" : "photos";
  const key = `${d.prefix}${folder}/${user}/${now.toISOString().slice(0, 10)}/${uploadId}.${t.ext}`;
  const rec: UploadRecord = { uploadId, owner: user, kind: t.kind, mime, bytes: 0, sha256: "", key, status: "pending",
    createdAt: now.toISOString() };
  await putJson(d, `${d.prefix}uploads/${uploadId}.json`, rec);
  const url = await getSignedUrl(d.client, new PutObjectCommand({ Bucket: d.bucket, Key: key, ContentType: mime }),
    { expiresIn: URL_SECONDS });
  return {
    uploadId, kind: t.kind, status: "pending" as const, method: "PUT" as const, url,
    headers: { "Content-Type": mime }, maxBytes: LIMITS[t.kind],
    expiresAt: new Date(now.getTime() + URL_SECONDS * 1000).toISOString(),
  };
}

export async function complete(id: string, d: Deps): Promise<UploadRecord> {
  if (!UPLOAD_ID.test(id)) throw new Fail(404, "No such upload.");
  const recKey = `${d.prefix}uploads/${id}.json`;
  const rec = (await getJson(d, recKey)) as UploadRecord | null;
  if (!rec || rec.owner !== DEMO_USER) throw new Fail(404, "No such upload.");
  if (rec.status === "ready") return rec;
  const head = await d.client.send(new HeadObjectCommand({ Bucket: d.bucket, Key: rec.key })).catch((e: any) => {
    if (e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404) throw new Fail(409, "The file is not there yet. PUT it to the presigned URL first.");
    throw e;
  });
  const size = Number(head.ContentLength ?? 0);
  const limit = LIMITS[rec.kind];
  if (size === 0 || size > limit) {
    await d.client.send(new DeleteObjectCommand({ Bucket: d.bucket, Key: rec.key })).catch(() => {});
    throw new Fail(400, size === 0 ? "file is empty" : `${rec.kind} is over ${limit / MB} MB; it was deleted. Ask for a new URL.`);
  }
  const obj = await d.client.send(new GetObjectCommand({ Bucket: d.bucket, Key: rec.key }));
  const hash = crypto.createHash("sha256");
  for await (const c of obj.Body as AsyncIterable<Uint8Array>) hash.update(c);
  const ready: UploadRecord = { ...rec, bytes: size, sha256: hash.digest("hex"), status: "ready" };
  await putJson(d, recKey, ready);
  return ready;
}
