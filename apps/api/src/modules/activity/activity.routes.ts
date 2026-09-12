import { Router } from "express";
import { activityController } from "./controllers/activity.controller.js";
import { eventController } from "./controllers/event.controller.js";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { getRoundChecks } from "../verification/verification.controller.js";

const router: Router = Router();

// Public User Routes
router.get("/events/public", requireAuth, eventController.getPublicActiveEvents.bind(eventController));
router.get("/events/public/:eventId", requireAuth, eventController.getPublicEventById.bind(eventController));
router.post("/events/public/:eventId/participate", requireAuth, eventController.participateInEvent.bind(eventController));
router.get("/tokens/my", requireAuth, eventController.getMyTokens.bind(eventController));
router.patch("/tokens/:submissionId/dead", requireAdmin, eventController.markTreeDead.bind(eventController));
router.get("/participations/my", requireAuth, eventController.getMyParticipations.bind(eventController));

// Submissions (User)
router.get("/participations/my/:participationId/submissions", requireAuth, eventController.getMySubmissions.bind(eventController));
router.post("/participations/my/:participationId/submissions", requireAuth, eventController.createSubmissionThread.bind(eventController));
router.post("/participations/my/:participationId/submissions/:threadId/rounds", requireAuth, eventController.submitActivityRound.bind(eventController));
router.patch("/participations/my/:participationId/submissions/:threadId/rounds/:submissionId", requireAuth, eventController.updateActivityRound.bind(eventController));

// Templates (Admin)
router.get("/", requireAdmin, activityController.getActiveActivities.bind(activityController));

// Events (Admin)
// What the verification checks found for a round (video, identification, similarity).
router.get("/submissions/rounds/:roundId/checks", requireAdmin, getRoundChecks);
router.post("/events", requireAdmin, eventController.createEvent.bind(eventController));
router.get("/events", requireAdmin, eventController.getActiveEvents.bind(eventController));
router.get("/events/:eventId", requireAdmin, eventController.getEventById.bind(eventController));
router.patch("/events/:eventId", requireAdmin, eventController.updateEvent.bind(eventController));
router.delete("/events/:eventId", requireAdmin, eventController.deleteEvent.bind(eventController));
router.get("/events/:eventId/participants", requireAdmin, eventController.getEventParticipants.bind(eventController));
router.get("/events/:eventId/submissions", requireAdmin, eventController.getAllEventSubmissions.bind(eventController));

// Admin Submissions
router.get("/participations/:participationId/submissions", requireAdmin, eventController.getAdminSubmissions.bind(eventController));
router.patch("/participations/:participationId/submissions/:threadId/rounds/:submissionId/review", requireAdmin, eventController.reviewActivityRound.bind(eventController));

export default router;