import { Router } from "express";
import { getCloudinarySignature } from "./upload.controller.js";

const router: Router = Router();

// This endpoint generates a secure signature for the mobile app to upload to Cloudinary directly
router.get("/signature", getCloudinarySignature);

export default router;
