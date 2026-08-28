import { Response, NextFunction } from "express";
import { CreateProfileSchema } from "@repo/shared";
import { profileService } from "../services/profile.service.js";
import { ApiResponse, ApiError } from "../../../utils/api-response.js";
import { AuthenticatedRequest } from "../../auth/auth.middleware.js";

export class ProfileController {
  async getMyProfiles(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new ApiError(401, "User ID not found in token");

      const profiles = await profileService.getMyProfiles(userId);
      return res.status(200).json(new ApiResponse(200, profiles, "Profiles retrieved successfully"));
    } catch (err) { next(err); }
  }

  async createProfile(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new ApiError(401, "User ID not found in token");

      const result = CreateProfileSchema.safeParse(req.body);
      if (!result.success) throw new ApiError(400, result.error.errors[0]?.message || "Validation failed");

      const newProfile = await profileService.createProfile(userId, result.data);
      return res.status(201).json(new ApiResponse(201, newProfile, "Profile created successfully"));
    } catch (err) { next(err); }
  }
}

export const profileController = new ProfileController();
