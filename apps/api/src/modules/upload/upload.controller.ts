import { Request, Response } from "express";
import { ApiError } from "../../utils/api-response.js";
import crypto from "crypto";

/**
 * Hands the client a one-shot, pre-signed URL to upload a photo or a video
 * straight into Supabase Storage.
 *
 * This replaced Cloudinary. Submission photos are pictures of beneficiaries'
 * property, and keeping them in the same project as the records they belong to
 * means one set of access rules rather than a second vendor with its own.
 *
 * The file never passes through this server -- it only signs the request, the
 * device uploads directly. That keeps a multi-megabyte photo or video off the
 * API's memory and off its bandwidth.
 *
 * The service-role key is used because signing requires bypassing row-level
 * security. It must never reach the client, which is exactly why this endpoint
 * exists instead of the app talking to Storage itself.
 *
 * Videos from a current app go through /upload/video/start instead, which uses
 * Cloudflare R2 in parts when it is set up. This endpoint still serves photos,
 * and videos from apps installed before that change.
 */
const PHOTO_BUCKET = "submissions";

/** Videos have their own bucket so the photo bucket's 10 MB image-only limit stays tight. */
export const VIDEO_BUCKET = "submission-videos";

const PHOTO_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "heic"];

/** The video types every storage accepts, by file extension. */
export const VIDEO_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  "3gp": "video/3gpp",
};

/**
 * Signs a one-shot upload into a Supabase bucket. Shared by the photo endpoint
 * and by the video endpoint while R2 is not set up.
 */
export async function signSupabaseUpload(bucket: string, path: string) {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new ApiError(
      500,
      "Storage is not configured on the server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const signRes = await fetch(
    `${SUPABASE_URL}/storage/v1/object/upload/sign/${bucket}/${path}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    },
  );

  if (!signRes.ok) {
    const detail = await signRes.text();
    console.error("[upload] Supabase refused to sign:", signRes.status, detail);
    throw new ApiError(502, "Could not prepare the upload. Please try again.");
  }

  // Supabase returns a relative url, e.g. /object/upload/sign/<bucket>/<path>?token=...
  const { url } = (await signRes.json()) as { url: string };

  return {
    // PUT the file here. One use, and it expires.
    uploadUrl: `${SUPABASE_URL}/storage/v1${url}`,
    // Where it will be readable afterwards. Both buckets are public-read so
    // the reviewer's screen can show a photo or play a video without minting
    // a URL each time.
    publicUrl: `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`,
    path,
    bucket,
  };
}

export const getUploadUrl = async (req: Request, res: Response) => {
  // Only the extension is taken from the caller, and only from a fixed list --
  // a client-supplied path would let one user overwrite another's file.
  const requested = String(req.query.ext ?? "jpg").toLowerCase();
  const isVideo = requested in VIDEO_TYPES;
  const ext = isVideo || PHOTO_EXTENSIONS.includes(requested) ? requested : "jpg";
  const bucket = isVideo ? VIDEO_BUCKET : PHOTO_BUCKET;

  const userId = (req as any).user?.userId ?? "anonymous";
  const path = `${userId}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;

  res.json({ success: true, data: await signSupabaseUpload(bucket, path) });
};
