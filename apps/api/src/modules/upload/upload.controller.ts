import { Request, Response } from "express";
import { ApiError } from "../../utils/api-response.js";
import crypto from "crypto";

/**
 * Hands the client a one-shot, pre-signed URL to upload a photo straight into
 * Supabase Storage.
 *
 * This replaced Cloudinary. Submission photos are pictures of beneficiaries'
 * property, and keeping them in the same project as the records they belong to
 * means one set of access rules rather than a second vendor with its own.
 *
 * The image never passes through this server -- it only signs the request, the
 * device uploads directly. That keeps a multi-megabyte photo off the API's
 * memory and off its bandwidth.
 *
 * The service-role key is used because signing requires bypassing row-level
 * security. It must never reach the client, which is exactly why this endpoint
 * exists instead of the app talking to Storage itself.
 */
const BUCKET = "submissions";

export const getUploadUrl = async (req: Request, res: Response) => {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new ApiError(
      500,
      "Storage is not configured on the server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  // Only the extension is taken from the caller, and only from a fixed list --
  // a client-supplied path would let one user overwrite another's photo.
  const requested = String(req.query.ext ?? "jpg").toLowerCase();
  const ext = ["jpg", "jpeg", "png", "webp", "heic"].includes(requested) ? requested : "jpg";

  const userId = (req as any).user?.userId ?? "anonymous";
  const path = `${userId}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;

  const signRes = await fetch(
    `${SUPABASE_URL}/storage/v1/object/upload/sign/${BUCKET}/${path}`,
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

  res.json({
    success: true,
    data: {
      // PUT the file here. One use, and it expires.
      uploadUrl: `${SUPABASE_URL}/storage/v1${url}`,
      // Where it will be readable afterwards. The bucket is public-read so the
      // reviewer's screen can show the photo without minting a URL each time.
      publicUrl: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
      path,
      bucket: BUCKET,
    },
  });
};
