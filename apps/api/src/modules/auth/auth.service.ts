import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { db } from "../../db/index.js";
import { users } from "../user/schema/user.schema.js";
import { eq, or } from "drizzle-orm";
import { EmailOTPService, MobileOTPService } from "./otp.service.js";
import { OTPSignupTemplate, OTPPasswordResetTemplate } from "../../utils/templates/message.template.js";
import { SignupDto, VerifyOtpDto, LoginDto, ForgotPasswordDto, ResetPasswordDto } from "@repo/shared";
import crypto from "crypto";
import { ApiError } from "../../utils/api-response.js";

export const otpStore = new Map<string, { otp: string, emailOtp?: string, data: any, expiresAt: number }>();
const emailOtpService = new EmailOTPService();
const mobileOtpService = new MobileOTPService();

export class AuthService {
  async signup(data: SignupDto) {
    const conditions = [eq(users.phone, data.phone)];
    if (data.email) conditions.push(eq(users.email, data.email));

    const existing = await db.select().from(users).where(or(...conditions)).limit(1);
    if (existing.length > 0) {
      throw new ApiError(409, "User already exists with this phone or email");
    }

    const phoneOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const emailOtp = data.email ? Math.floor(100000 + Math.random() * 900000).toString() : undefined;
    
    otpStore.set(data.phone, {
      otp: phoneOtp,
      emailOtp,
      data,
      expiresAt: Date.now() + 10 * 60 * 1000 // 10 mins
    });

    await mobileOtpService.sendOTP(data.phone, phoneOtp, new OTPSignupTemplate());
    if (data.email && emailOtp) {
      await emailOtpService.sendOTP(data.email, emailOtp, new OTPSignupTemplate());
    }

    return { phone: data.phone, message: data.email ? "OTP sent to both phone and email" : "OTP sent to phone" };
  }

  async verifyOtp(data: VerifyOtpDto) {
    const { phone, phoneOtp, emailOtp } = data;
    const stored = otpStore.get(phone);

    if (!stored) throw new ApiError(401, "Invalid request or OTP has expired");

    if (stored.otp !== phoneOtp) {
      throw new ApiError(401, "Invalid phone OTP");
    }

    if (stored.data.email && stored.emailOtp !== emailOtp) {
      throw new ApiError(401, "Invalid email OTP");
    }

    if (Date.now() > stored.expiresAt) {
      otpStore.delete(phone);
      throw new ApiError(401, "OTP has expired");
    }

    const hashedPassword = await bcrypt.hash(stored.data.password, 10);

    const [newUser] = await db.insert(users).values({
      name: stored.data.name,
      email: stored.data.email || null,
      phone: stored.data.phone,
      password: hashedPassword, 
    }).returning();

    otpStore.delete(phone);
    if (!newUser) throw new ApiError(500, "Failed to create user");
    
    const { password, ...userWithoutPassword } = newUser;
    return userWithoutPassword;
  }

  async sendLoginOtp(phone: string) {
    const [user] = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
    if (!user) throw new ApiError(404, "User not found");
    if (user.status !== 'ACTIVE') throw new ApiError(403, `User account is ${user.status.toLowerCase()}`);

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    otpStore.set(phone, {
      otp,
      data: { id: user.id },
      expiresAt: Date.now() + 5 * 60 * 1000 // 5 mins
    });

    await mobileOtpService.sendOTP(phone, otp, new OTPSignupTemplate()); // Reusing template for now
    return { message: "Login OTP sent successfully" };
  }

  async login(data: LoginDto) {
    const [user] = await db.select().from(users).where(eq(users.phone, data.phone)).limit(1);
    if (!user) throw new ApiError(401, "Invalid credentials");
    if (user.status !== 'ACTIVE') throw new ApiError(403, `User account is ${user.status.toLowerCase()}`);

    if (data.password) {
      const isMatch = await bcrypt.compare(data.password, user.password);
      if (!isMatch) throw new ApiError(401, "Invalid credentials");
    } else if (data.otp) {
      const stored = otpStore.get(data.phone);
      if (!stored || stored.otp !== data.otp) throw new ApiError(401, "Invalid or missing OTP");
      if (Date.now() > stored.expiresAt) {
        otpStore.delete(data.phone);
        throw new ApiError(401, "OTP has expired");
      }
      otpStore.delete(data.phone);
    } else {
      throw new ApiError(400, "Either password or OTP must be provided");
    }

    const payload = { userId: user.id };
    const secret = process.env.JWT_SECRET!;
    const token = jwt.sign(payload, secret, { expiresIn: '7d' });

    const { password, ...rest } = user;
    return { token, user: rest };
  }

  async forgotPassword(data: ForgotPasswordDto) {
    const [user] = await db.select().from(users).where(eq(users.phone, data.phone)).limit(1);
    if (!user) throw new ApiError(404, "User not found");

    const token = Math.floor(100000 + Math.random() * 900000).toString(); // 6 digit OTP for SMS
    
    otpStore.set(data.phone, {
      otp: token,
      data: { id: user.id },
      expiresAt: Date.now() + 15 * 60 * 1000 // 15 mins expiry for reset link
    });

    await mobileOtpService.sendOTP(data.phone, token, new OTPPasswordResetTemplate());
    return { identifier: data.phone };
  }

  async resetPassword(data: ResetPasswordDto) {
    const { identifier, token, newPassword } = data;
    const stored = otpStore.get(identifier);

    if (!stored || stored.otp !== token) throw new ApiError(401, "Invalid or missing reset token");
    if (Date.now() > stored.expiresAt) {
      otpStore.delete(identifier);
      throw new ApiError(401, "Reset link has expired");
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db.update(users).set({ password: hashedPassword }).where(eq(users.phone, identifier));

    otpStore.delete(identifier);
    return true;
  }

  async refreshToken(token: string) {
    try {
      const secret = process.env.JWT_SECRET!;
      // Verify the old token. If it's already expired, this will throw, which is correct
      // because we don't want to refresh tokens that have been dead for a long time.
      const decoded = jwt.verify(token, secret) as unknown as { userId: string };
      
      // Issue a new token rolling the 7d expiry forward
      const newToken = jwt.sign({ userId: decoded.userId }, secret, { expiresIn: '7d' });
      return { token: newToken };
    } catch (err) {
      throw new ApiError(401, "Token is invalid or completely expired");
    }
  }
}

export const authService = new AuthService();

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, value] of otpStore.entries()) {
    if (now > value.expiresAt) otpStore.delete(key);
  }
}, 5 * 60 * 1000);
cleanupInterval.unref();
