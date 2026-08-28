import { db } from "../../../db/index.js";
import { userProfiles } from "../schema/profile.schema.js";
import { users } from "../schema/user.schema.js";
import { eq } from "drizzle-orm";
import { ApiError } from "../../../utils/api-response.js";
import { CreateProfileDto } from "@repo/shared";

export class ProfileService {
  async getMyProfiles(userId: string) {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new ApiError(404, "User not found");

    const profiles = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId));
    const { password, ...safeUser } = user;
    
    return {
      user: safeUser,
      profiles
    };
  }

  async createProfile(userId: string, data: CreateProfileDto) {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new ApiError(404, "User not found");

    const accountId = `ECO${Date.now().toString().slice(-8)}${Math.floor(1000 + Math.random() * 9000)}`;

    const [newProfile] = await db.insert(userProfiles).values({
      accountId,
      userId,
      address: data.address,
      role: 'USER',
      status: 'PENDING'
    }).returning();

    return newProfile;
  }
}

export const profileService = new ProfileService();
