import { useQuery } from '@tanstack/react-query';
import { activityApi } from '../api/activity.api';

export const useActivities = (search?: string) => {
  return useQuery({
    queryKey: ['activities', search],
    queryFn: () => activityApi.getActivities(search),
  });
};
