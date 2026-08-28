import { apiClient } from './client';
import { GetActivitiesResponseDto } from '@repo/shared';

export const activityApi = {
  /**
   * Fetches the active activity templates and their versions
   */
  getActivities: async (search?: string): Promise<GetActivitiesResponseDto> => {
    const response = await apiClient.get<GetActivitiesResponseDto>('/activities', {
      params: search ? { search } : undefined
    });
    return response.data;
  },
};
