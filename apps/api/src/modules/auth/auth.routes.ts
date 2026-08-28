import { Router } from "express";
import { authController } from "./auth.controller.js";

const router: Router = Router();

router.post("/signup", authController.signup.bind(authController));
router.post("/verify-otp", authController.verifyOtp.bind(authController));

router.post("/login-otp", authController.sendLoginOtp.bind(authController));
router.post("/signin", authController.login.bind(authController));

router.post("/forgot-password", authController.forgotPassword.bind(authController));
router.post("/reset-password", authController.resetPassword.bind(authController));
router.post("/refresh-token", authController.refreshToken.bind(authController));

export default router;