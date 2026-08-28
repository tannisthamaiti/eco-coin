import { apiClient } from './client';
import type { CreateProfileDto, ApiResponse, AuthUser } from '@repo/shared';

// We define a basic interface for what the backend returns for a Profile
export interface UserProfile {
  accountId: string;
  userId: string;
  role: 'USER' | 'ADMIN';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  address: {
    country: string;
    state: string;
    district: string;
    block: string;
    village: string;
    pincode: string;
    restAddress: string;
  };
  verifiedBy?: string;
  verifiedAt?: string;
  submittedAt?: string;
  updatedAt?: string;
}

export const userApi = {
  getMyProfiles: async () => {
    const response = await apiClient.get<ApiResponse<{ user: AuthUser, profiles: UserProfile[] }>>('/users/me');
    return response.data;
  },

  createProfile: async (data: CreateProfileDto) => {
    const response = await apiClient.post<ApiResponse<UserProfile>>('/users/me/create-profile', data);
    return response.data;
  }
};
