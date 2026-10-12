import { Router } from "express";
import { getOne, mine, queue, review, start, submit } from "./controllers/recitation.controller.js";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";

const router: Router = Router();

// Paani Baawni recitation. Clips are uploaded through /upload/video first; these
// routes only hand out the stanzas, accept the finished set, and report results.
// The checking itself is done by apps/recitation-worker, in the background.
router.post("/start", requireAuth, start);
router.get("/mine", requireAuth, mine);

// Officers. Declared before "/:id" so "admin" is never read as an attempt id.
router.get("/admin/queue", requireAdmin, queue);
router.patch("/admin/:id/review", requireAdmin, review);

router.post("/:id/submit", requireAuth, submit);
router.get("/:id", requireAuth, getOne);

export default router;
