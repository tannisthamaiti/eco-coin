import { Router } from "express";
import { getOne, mine, queue, review, start, submit, workerClaim, workerResult } from "./controllers/recitation.controller.js";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { requireWorker } from "./worker.middleware.js";

const router: Router = Router();

// Paani Baawni recitation. Clips are uploaded through /upload/video first; these
// routes only hand out the stanzas, accept the finished set, and report results.
// The checking itself is done by apps/recitation-worker, in the background.
router.post("/start", requireAuth, start);
router.get("/mine", requireAuth, mine);

// Officers. Declared before "/:id" so "admin" is never read as an attempt id.
router.get("/admin/queue", requireAdmin, queue);
router.patch("/admin/:id/review", requireAdmin, review);

// The background checker: next job, and its result. Shared-secret auth, not a user.
router.post("/worker/claim", requireWorker, workerClaim);
router.post("/worker/:id/result", requireWorker, workerResult);

router.post("/:id/submit", requireAuth, submit);
router.get("/:id", requireAuth, getOne);

export default router;
