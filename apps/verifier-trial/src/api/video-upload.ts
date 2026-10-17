import crypto from "crypto";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { verifierPrefix, verifierR2FromEnv } from "../../../api/src/modules/verifier/verifier.store.js";
import { body, handler, query, send, userIdOf } from "../common.js";

/**
 * Direct video upload to R2, in parts, so large clips never pass through Vercel
 * (which takes at most 4.5 MB per request).
 *
 *   POST /api/video-upload?action=start     { type, bytes }            -> { key, uploadId, partSize, parts: [{ partNumber, url }] }
 *   PUT  each part's bytes to its url (straight to R2), keep the ETag response header
 *   POST /api/video-upload?action=complete  { key, uploadId, parts: [{ partNumber, etag }] }  -> { url }
 *   POST /api/video-upload?action=abort     { key, uploadId }
 *
 * The server picks the name, inside the logged-in user's folder, and only that
 * user may complete or cancel it. Part links expire after an hour. Unfinished
 * uploads are removed by the bucket's lifecycle rule after a day. The bucket
 * needs a CORS rule allowing PUT from the trial's address and exposing ETag.
 */
const PART_SIZE = 10 * 1024 * 1024;
const MAX_BYTES = 200 * 1024 * 1024;
const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

export default handler(["POST"], "login", async (req, res, ctx) => {
  const r2 = verifierR2FromEnv();
  if (!r2) return send(res, 503, { message: "R2 is not set up for the trial." });
  const user = userIdOf(ctx);
  const folder = `${verifierPrefix()}videos/${user}/`;
  const action = query(req, "action");
  const b = await body<any>(req);

  if (action === "start") {
    const type = String(b.type ?? "").toLowerCase();
    const bytes = Number(b.bytes);
    if (!EXT[type]) return send(res, 415, { message: "Send an mp4, mov or webm video." });
    if (!Number.isFinite(bytes) || bytes <= 0) return send(res, 400, { message: "The video's size is needed to plan the upload." });
    if (bytes > MAX_BYTES) return send(res, 413, { message: "The video is larger than 200 MB." });
    const key = `${folder}${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${EXT[type]}`;
    const { UploadId } = await r2.client.send(new CreateMultipartUploadCommand({ Bucket: r2.bucket, Key: key, ContentType: type }));
    const count = Math.ceil(bytes / PART_SIZE);
    const parts = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        getSignedUrl(r2.client, new UploadPartCommand({ Bucket: r2.bucket, Key: key, UploadId, PartNumber: i + 1 }), { expiresIn: 3600 })
          .then((url) => ({ partNumber: i + 1, url })),
      ),
    );
    return send(res, 201, { key, uploadId: UploadId, partSize: PART_SIZE, parts });
  }

  const key = String(b.key ?? "");
  const uploadId = String(b.uploadId ?? "");
  if (!key.startsWith(folder) || key.includes("..") || !uploadId) return send(res, 403, { message: "This upload does not belong to you." });

  if (action === "complete") {
    const parts = Array.isArray(b.parts) ? b.parts : [];
    const ok = parts.length > 0 && parts.every((p: any) => Number.isInteger(p?.partNumber) && typeof p?.etag === "string" && p.etag);
    if (!ok) return send(res, 400, { message: "The list of uploaded parts is incomplete." });
    await r2.client.send(new CompleteMultipartUploadCommand({
      Bucket: r2.bucket, Key: key, UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p: any) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
    }));
    const base = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
    return send(res, 200, { url: `${base}/${key}` });
  }

  if (action === "abort") {
    await r2.client.send(new AbortMultipartUploadCommand({ Bucket: r2.bucket, Key: key, UploadId: uploadId })).catch(() => {});
    return send(res, 200, { aborted: true });
  }
  send(res, 400, { message: "Use action=start, complete or abort." });
});
