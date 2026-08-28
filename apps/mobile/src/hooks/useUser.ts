import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { userApi } from '../api/user.api';
import type { CreateProfileDto } from '@repo/shared';

export const USER_KEYS = {
  all: ['users'] as const,
  profiles: () => [...USER_KEYS.all, 'profiles'] as const,
};

export const useUserProfiles = () => {
  return useQuery({
    queryKey: USER_KEYS.profiles(),
    queryFn: async () => {
      const res = await userApi.getMyProfiles();
      return res.data;
    },
  });
};

export const useCreateProfileMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateProfileDto) => userApi.createProfile(data),
    onSuccess: () => {
      // Invalidate profiles list to trigger a refetch
      queryClient.invalidateQueries({ queryKey: USER_KEYS.profiles() });
    },
  });
};
