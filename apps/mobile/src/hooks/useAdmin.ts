import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '../api/admin.api';

export const useAllUsers = (page: number, limit: number, search: string) => {
  return useQuery({
    queryKey: ['admin-users', page, limit, search],
    queryFn: () => adminApi.getAllUsers(page, limit, search),
    staleTime: 5 * 60 * 1000,
  });
};

export const useProfileApplications = (page: number, limit: number, search: string) => {
  return useQuery({
    queryKey: ['admin-profile-applications', page, limit, search],
    queryFn: () => adminApi.getProfileApplications(page, limit, search),
    staleTime: 5 * 60 * 1000,
  });
};

export const useUserDetails = (userId: string | null) => {
  return useQuery({
    queryKey: ['admin-user-details', userId],
    queryFn: () => adminApi.getUserDetails(userId!),
    enabled: !!userId,
  });
};

export const useProcessProfileApplication = () => {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: ({ applicationId, status }: { applicationId: string, status: 'APPROVED' | 'REJECTED' }) => 
      adminApi.processProfileApplication(applicationId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-profile-applications'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-user-details'] });
    }
  });
};
