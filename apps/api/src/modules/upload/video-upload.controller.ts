import { Request, Response } from "express";
import crypto from "crypto";
import { ApiError } from "../../utils/api-response.js";
import { VIDEO_TYPES } from "./upload.controller.js";
import {
  abortMultipart,
  completeMultipart,
  MAX_VIDEO_UPLOAD_BYTES,
  publicVideoUrl,
  r2Video,
  startMultipart,
} from "./video-storage.js";

/**
 * Video uploads, in three steps: start, send the parts, complete.
 *
 *   POST /upload/video/start     { ext, bytes }
 *                              ->  { provider: "r2", key, uploadId, partSize, parts: [{ partNumber, url }], publicUrl }
 *   PUT each part to its url, keeping the ETag the storage returns
 *   POST /upload/video/complete  { key, uploadId, parts: [{ partNumber, etag }] }  ->  { publicUrl }
 *   POST /upload/video/abort     { key, uploadId }   when the app gives up
 *
 * The file never passes through this server. The API only decides the name,
 * signs the parts and joins them, as the photo endpoint only signs.
 *
 * R2 ONLY. There is no second place a video can go. Without R2 set up, an
 * upload is refused rather than quietly written somewhere else, so every video
 * is in one store and no round points at a file the rest cannot find.
 */

const NO_STORAGE = "Video storage is not set up on the server, so videos cannot be uploaded yet.";

const userIdOf = (req: Request): string => (req as any).user?.userId ?? "anonymous";

/** A key belongs to the user whose folder it is in; nobody may finish or cancel another's upload. */
function assertOwnKey(req: Request, key: unknown): string {
  if (typeof key !== "string" || !key.startsWith(`videos/${userIdOf(req)}/`) || key.includes("..")) {
    throw new ApiError(403, "This upload does not belong to you.");
  }
  return key;
}

function requireUploadId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) {
    throw new ApiError(400, "The upload id is missing.");
  }
  return value;
}

export const startVideoUpload = async (req: Request, res: Response) => {
  const ext = String(req.body?.ext ?? "mp4").toLowerCase();
  const contentType = VIDEO_TYPES[ext];
  if (!contentType) throw new ApiError(400, "Only mp4, mov and 3gp videos can be uploaded.");

  const bytes = Number(req.body?.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    throw new ApiError(400, "The video's size is needed to plan the upload.");
  }
  if (bytes > MAX_VIDEO_UPLOAD_BYTES) {
    throw new ApiError(413, "The video is larger than 200 MB. Record 30 seconds in the app instead.");
  }

  // The name is chosen here, never by the caller, so one user cannot overwrite
  // another's video.
  const name = `${userIdOf(req)}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;

  const r2 = r2Video();
  if (!r2) throw new ApiError(503, NO_STORAGE);

  const key = `videos/${name}`;
  const plan = await startMultipart(r2, key, contentType, bytes);
  res.json({ success: true, data: { provider: "r2", key, ...plan, publicUrl: publicVideoUrl(r2, key) } });
};

export const completeVideoUpload = async (req: Request, res: Response) => {
  const r2 = r2Video();
  if (!r2) throw new ApiError(503, NO_STORAGE);

  const key = assertOwnKey(req, req.body?.key);
  const uploadId = requireUploadId(req.body?.uploadId);
  const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
  const valid =
    parts.length > 0 &&
    parts.length <= 10_000 &&
    parts.every(
      (p: any) => Number.isInteger(p?.partNumber) && p.partNumber >= 1 && p.partNumber <= 10_000 && typeof p?.etag === "string" && p.etag.length > 0,
    );
  if (!valid) throw new ApiError(400, "The list of uploaded parts is incomplete.");

  try {
    await completeMultipart(r2, key, uploadId, parts);
  } catch (err) {
    console.error("[upload] R2 could not join the parts:", (err as Error).message);
    throw new ApiError(502, "The video's parts could not be joined. Please try the upload again.");
  }
  res.json({ success: true, data: { publicUrl: publicVideoUrl(r2, key) } });
};

export const abortVideoUpload = async (req: Request, res: Response) => {
  const r2 = r2Video();
  if (!r2) {
    // Nothing was opened, so nothing to cancel.
    res.json({ success: true, data: { aborted: false } });
    return;
  }
  const key = assertOwnKey(req, req.body?.key);
  const uploadId = requireUploadId(req.body?.uploadId);
  try {
    await abortMultipart(r2, key, uploadId);
  } catch (err) {
    // Nothing for the app to do about it. An R2 lifecycle rule that removes
    // unfinished uploads after a day catches anything left behind.
    console.warn("[upload] R2 could not cancel an upload:", (err as Error).message);
  }
  res.json({ success: true, data: { aborted: true } });
};
