import { apiClient } from './client';
import type { 
  SignupDto, 
  SignupResponse, 
  LoginDto, 
  LoginResponse,
  VerifyOtpDto,
  VerifyOtpResponse,
  GenericAuthResponse,
  ForgotPasswordDto,
  ForgotPasswordResponse,
  ResetPasswordDto,
  ApiResponse
} from '@repo/shared';


export const authApi = {
  signup: async (data: SignupDto) => {
    const response = await apiClient.post<SignupResponse>('/auth/signup', data);
    return response.data;
  },
  
  verifyOtp: async (data: VerifyOtpDto) => {
    const response = await apiClient.post<VerifyOtpResponse>('/auth/verify-otp', data);
    return response.data;
  },
  
  sendLoginOtp: async (data: { phone: string }) => {
    const response = await apiClient.post<GenericAuthResponse>('/auth/login-otp', data);
    return response.data;
  },
  
  login: async (data: LoginDto) => {
    const response = await apiClient.post<LoginResponse>('/auth/signin', data);
    return response.data;
  },
  
  forgotPassword: async (data: ForgotPasswordDto) => {
    const response = await apiClient.post<ForgotPasswordResponse>('/auth/forgot-password', data);
    return response.data;
  },

  resetPassword: async (data: ResetPasswordDto) => {
    const response = await apiClient.post<GenericAuthResponse>('/auth/reset-password', data);
    return response.data;
  },

  refreshToken: async (token: string) => {
    const response = await apiClient.post<ApiResponse<{ token: string }>>('/auth/refresh-token', { token });
    return response.data;
  }
};
