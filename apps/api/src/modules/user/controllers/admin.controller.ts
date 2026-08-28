import { Response, NextFunction } from "express";
import { adminService } from "../services/admin.service.js";
import { profileService } from "../services/profile.service.js";
import { ApiResponse, ApiError } from "../../../utils/api-response.js";
import { AuthenticatedRequest } from "../../auth/auth.middleware.js";

export class AdminController {
  async getAllUsers(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const { search, page, limit } = req.query;
      const result = await adminService.getAllUsers({
        search: search as string,
        page: parseInt(page as string) || 1,
        limit: parseInt(limit as string) || 10
      });
      return res.status(200).json(new ApiResponse(200, result, "Users retrieved successfully"));
    } catch (err) { next(err); }
  }

  async getUserDetails(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const { userId } = req.params;
      if (!userId) throw new ApiError(400, "User ID is required");
      
      const details = await profileService.getMyProfiles(userId as string);
      return res.status(200).json(new ApiResponse(200, details, "User details retrieved successfully"));
    } catch (err) { next(err); }
  }

  async getProfileApplications(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const { search, page, limit } = req.query;
      const result = await adminService.getProfileApplications({
        search: search as string,
        page: parseInt(page as string) || 1,
        limit: parseInt(limit as string) || 10
      });
      return res.status(200).json(new ApiResponse(200, result, "Profile applications retrieved successfully"));
    } catch (err) { next(err); }
  }
  async processProfileApplication(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
    try {
      const { applicationId } = req.params;
      const { status } = req.body;
      const adminAccountId = req.adminAccountId!;
      
      if (!['APPROVED', 'REJECTED'].includes(status)) {
        throw new ApiError(400, "Invalid status. Must be APPROVED or REJECTED");
      }

      if (!applicationId) throw new ApiError(400, "Application ID is required");

      const result = await adminService.processProfileApplication(applicationId as string, status, adminAccountId);
      return res.status(200).json(new ApiResponse(200, result, `Application ${status.toLowerCase()} successfully`));
    } catch (err) { next(err); }
  }
}

export const adminController = new AdminController();
