import { Request, Response } from 'express';
import { activityService } from '../services/activity.service.js';
import { GetActivitiesResponseDto } from '@repo/shared';

export class ActivityController {
  
  /**
   * GET /activities
   * Fetch all active activities and their schemas
   * Protected: Admin Only
   */
  async getActiveActivities(req: Request, res: Response<GetActivitiesResponseDto | { success: boolean; message: string }>) {
    try {
      const search = req.query.search as string | undefined;
      const activities = await activityService.getActiveActivitiesWithVersions(search);
      
      res.status(200).json({
        success: true,
        data: activities
      });
    } catch (error) {
      console.error('Failed to get activities:', error);
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const activityController = new ActivityController();
