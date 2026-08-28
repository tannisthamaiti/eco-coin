import { z } from 'zod';

export const SignupSchema = z.object({
  name: z.string().min(2),
  phone: z.string().length(10),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(6),
});

export type SignupDto = z.infer<typeof SignupSchema>;

export const LoginSchema = z.object({
  phone: z.string().length(10),
  password: z.string().optional().or(z.literal('')),
  otp: z.string().length(6).optional().or(z.literal('')),
}).refine(data => data.password || data.otp, {
  message: "Either password or OTP must be provided",
  path: ["password"],
});

export type LoginDto = z.infer<typeof LoginSchema>;

export const ForgotPasswordSchema = z.object({
  phone: z.string().min(10),
}).refine(data => data.phone, {
  message: "Phone number is required",
  path: ["phone"],
});

export type ForgotPasswordDto = z.infer<typeof ForgotPasswordSchema>;

export const VerifyOtpSchema = z.object({
  phone: z.string().min(10),
  phoneOtp: z.string().length(6),
  emailOtp: z.string().length(6).optional().or(z.literal('')),
});

export type VerifyOtpDto = z.infer<typeof VerifyOtpSchema>;

export const ResetPasswordSchema = z.object({
  identifier: z.string(),
  token: z.string(),
  newPassword: z.string().min(6),
});

export type ResetPasswordDto = z.infer<typeof ResetPasswordSchema>;

// --- Response Types ---

export interface AuthUser {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: 'ACTIVE' | 'CLOSED' | 'BANNED';
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface ApiResponse<T = any> {
  statusCode: number;
  success: boolean;
  message: string;
  data: T;
}

export type SignupResponse = ApiResponse<{ phone: string; message: string }>;
export type VerifyOtpResponse = ApiResponse<AuthUser>;
export type LoginResponse = ApiResponse<{ token: string; user: AuthUser }>;
export type ForgotPasswordResponse = ApiResponse<{ identifier: string }>;
export type GenericAuthResponse = ApiResponse<true | { message: string }>;
