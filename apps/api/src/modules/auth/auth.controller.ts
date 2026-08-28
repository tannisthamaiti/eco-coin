import { NextFunction, Request, Response } from "express";
import { SignupSchema, VerifyOtpSchema, LoginSchema, ForgotPasswordSchema, ResetPasswordSchema } from "@repo/shared";
import { authService } from "./auth.service.js";
import { ApiResponse, ApiError } from "../../utils/api-response.js";

export class AuthController {
  async signup(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const result = SignupSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");
      
      const response = await authService.signup(result.data);
      return res.status(200).json(new ApiResponse(200, response, "OTP sent successfully"));
    } catch (err) { next(err); }
  }

  async verifyOtp(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const result = VerifyOtpSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");

      const user = await authService.verifyOtp(result.data);
      return res.status(201).json(new ApiResponse(201, user, "User verified and created successfully"));
    } catch (err) { next(err); }
  }

  async sendLoginOtp(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const { phone } = req.body;
      if (!phone) throw new ApiError(400, "Phone number is required");

      const response = await authService.sendLoginOtp(phone);
      return res.status(200).json(new ApiResponse(200, response, "Login OTP sent successfully"));
    } catch (err) { next(err); }
  }

  async login(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const result = LoginSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");

      const response = await authService.login(result.data);
      return res.status(200).json(new ApiResponse(200, response, "Login successful"));
    } catch (err) { next(err); }
  }

  async forgotPassword(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const result = ForgotPasswordSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");

      const response = await authService.forgotPassword(result.data);
      return res.status(200).json(new ApiResponse(200, response, "Password reset link sent successfully"));
    } catch (err) { next(err); }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      const result = ResetPasswordSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");

      const response = await authService.resetPassword(result.data);
      return res.status(200).json(new ApiResponse(200, response, "Password updated successfully"));
    } catch (err) { next(err); }
  }

  async refreshToken(req: Request, res: Response, next: NextFunction): Promise<any> {
    try {
      // Typically the client sends the token in the body for refresh, or in header. 
      // Let's accept it in the body for simplicity.
      const { token } = req.body;
      if (!token) throw new ApiError(400, "Token is required");

      const response = await authService.refreshToken(token);
      return res.status(200).json(new ApiResponse(200, response, "Token refreshed"));
    } catch (err) { next(err); }
  }
}

export const authController = new AuthController();
