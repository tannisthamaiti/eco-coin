import { apiClient } from './client';
import type { ApiResponse } from '@repo/shared';
import { UserProfile } from './user.api';

export interface AdminUserListItem {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: string;
  createdAt: string;
}

export interface AdminProfileApplicationItem {
  profile: UserProfile;
  user: {
    id: string;
    name: string;
    phone: string;
    email: string | null;
  };
}

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export const adminApi = {
  getAllUsers: async (page = 1, limit = 10, search = '') => {
    const response = await apiClient.get<ApiResponse<PaginatedResult<AdminUserListItem>>>('/users', {
      params: { page, limit, search }
    });
    return response.data.data;
  },

  getProfileApplications: async (page = 1, limit = 10, search = '') => {
    const response = await apiClient.get<ApiResponse<PaginatedResult<AdminProfileApplicationItem>>>('/users/profile-applications', {
      params: { page, limit, search }
    });
    return response.data.data;
  },

  getUserDetails: async (userId: string) => {
    // The backend returns details which includes user info and their profiles
    const response = await apiClient.get<ApiResponse<{ user: any, profiles: UserProfile[] }>>(`/users/details/${userId}`);
    return response.data.data;
  },

  processProfileApplication: async (applicationId: string, status: 'APPROVED' | 'REJECTED') => {
    const response = await apiClient.patch<ApiResponse<UserProfile>>(`/users/profile-applications/${applicationId}/process`, { status });
    return response.data.data;
  }
};
