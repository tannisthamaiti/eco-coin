import { Router } from "express";
import { getMechanisms, createPoll, getActivePolls, getPoll, castVote, closePoll, activatePoll } from "./controllers/vote.controller.js";
import { requireAuth, requireAdmin } from "../auth/auth.middleware.js";

const router: Router = Router();

// Admin / Public Mechanisms
router.get("/mechanisms", getMechanisms);

// Poll Management (Admin)
router.post("/polls", requireAdmin, createPoll);
router.post("/polls/:id/activate", requireAdmin, activatePoll);
router.post("/polls/:id/close", requireAdmin, closePoll);

// Voting (Users)
router.get("/polls", requireAuth, getActivePolls);
router.get("/polls/:id", requireAuth, getPoll);
router.post("/polls/:id/vote", requireAuth, castVote);

export default router;
