import { Router } from "express";
import { profileController } from "./controllers/profile.controller.js";
import { adminController } from "./controllers/admin.controller.js";
import { requireAuth, requireAdmin } from "../auth/auth.middleware.js";

const router: Router = Router();

// Require auth for all user routes
router.use(requireAuth);

router.get("/me", profileController.getMyProfiles.bind(profileController));
router.post("/me/create-profile", profileController.createProfile.bind(profileController));

// Admin routes
router.get("/", requireAdmin, adminController.getAllUsers.bind(adminController));
router.get("/details/:userId", requireAdmin, adminController.getUserDetails.bind(adminController));
router.get("/profile-applications", requireAdmin, adminController.getProfileApplications.bind(adminController));
router.patch("/profile-applications/:applicationId/process", requireAdmin, adminController.processProfileApplication.bind(adminController));

export default router;