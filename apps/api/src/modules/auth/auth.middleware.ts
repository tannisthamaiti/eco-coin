import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { ApiError } from "../../utils/api-response.js";
import { db } from "../../db/index.js";
import { userProfiles } from "../user/schema/profile.schema.js";
import { eq, and } from "drizzle-orm";

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
  };
  adminAccountId?: string;
}

export const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new ApiError(401, "Authentication required");
    }

    const token = authHeader.split(" ")[1];
    const secret = process.env.JWT_SECRET!;
    
    const decoded = jwt.verify(token!, secret) as unknown as { userId: string };
    req.user = decoded;
    
    next();
  } catch (err) {
    next(new ApiError(401, "Invalid or expired token"));
  }
};

export const requireAdmin = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new ApiError(401, "Authentication required");
    }

    const token = authHeader.split(" ")[1];
    const secret = process.env.JWT_SECRET!;
    
    const decoded = jwt.verify(token!, secret) as unknown as { userId: string };
    req.user = decoded;
    
    // Check if user has an ADMIN profile
    const profiles = await db.select().from(userProfiles)
      .where(
        and(
          eq(userProfiles.userId, req.user.userId),
          eq(userProfiles.role, 'ADMIN')
        )
      ).limit(1);

    if (profiles.length === 0) {
      throw new ApiError(403, "Admin privileges required");
    }

    req.adminAccountId = profiles[0]!.accountId;
    next();
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    next(new ApiError(401, "Invalid or expired token"));
  }
};
