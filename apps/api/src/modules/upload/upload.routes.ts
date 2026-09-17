import { Router } from "express";
import { getUploadUrl } from "./upload.controller.js";
import { abortVideoUpload, completeVideoUpload, startVideoUpload } from "./video-upload.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

const router: Router = Router();

// Hands out a one-shot pre-signed URL for uploading a submission photo to
// Supabase Storage.
//
// requireAuth is not optional here: without it anyone who can reach this API
// could mint upload URLs and fill the bucket. It was missing while this endpoint
// signed Cloudinary uploads too. The signed-in user's id also becomes the folder
// the photo lands in, so one user cannot overwrite another's.
router.get("/signature", requireAuth, getUploadUrl);

// Video uploads in parts to Cloudflare R2, or one PUT to Supabase while R2 is
// not set up. See video-upload.controller.ts. Signed in for the same reasons.
router.post("/video/start", requireAuth, startVideoUpload);
router.post("/video/complete", requireAuth, completeVideoUpload);
router.post("/video/abort", requireAuth, abortVideoUpload);

export default router;
