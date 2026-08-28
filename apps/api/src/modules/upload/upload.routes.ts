import { Router } from "express";
import { getUploadUrl } from "./upload.controller.js";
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

export default router;
