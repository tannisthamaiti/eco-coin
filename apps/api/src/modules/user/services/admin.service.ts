import { db } from "../../../db/index.js";
import { userProfiles } from "../schema/profile.schema.js";
import { users } from "../schema/user.schema.js";
import { eq, or, ilike, and, sql } from "drizzle-orm";

export class AdminService {
  async getAllUsers(params: { search?: string, page: number, limit: number }) {
    const { search, page, limit } = params;
    const offset = (page - 1) * limit;

    let condition = undefined;
    if (search) {
      condition = or(
        ilike(users.name, `%${search}%`),
        ilike(users.email, `%${search}%`),
        ilike(users.phone, `%${search}%`)
      );
    }

    const data = await db.select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      email: users.email,
      status: users.status,
      createdAt: users.createdAt,
    }).from(users).where(condition).limit(limit).offset(offset);

    const totalCountQuery = await db.select({ count: sql<number>`count(*)` }).from(users).where(condition);
    const total = Number(totalCountQuery[0]?.count || 0);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  async getProfileApplications(params: { search?: string, page: number, limit: number }) {
    const { search, page, limit } = params;
    const offset = (page - 1) * limit;

    let searchCondition = undefined;
    if (search) {
      searchCondition = or(
        ilike(users.name, `%${search}%`),
        ilike(users.email, `%${search}%`),
        ilike(users.phone, `%${search}%`),
        ilike(userProfiles.accountId, `%${search}%`)
      );
    }

    const condition = and(
      eq(userProfiles.status, 'PENDING'),
      searchCondition
    );

    const data = await db.select({
      profile: userProfiles,
      user: {
        id: users.id,
        name: users.name,
        phone: users.phone,
        email: users.email
      }
    })
    .from(userProfiles)
    .innerJoin(users, eq(userProfiles.userId, users.id))
    .where(condition)
    .limit(limit)
    .offset(offset);

    const totalCountQuery = await db.select({ count: sql<number>`count(*)` })
      .from(userProfiles)
      .innerJoin(users, eq(userProfiles.userId, users.id))
      .where(condition);
    
    const total = Number(totalCountQuery[0]?.count || 0);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };
  }
  async processProfileApplication(accountId: string, status: 'APPROVED' | 'REJECTED', adminAccountId: string) {
    const updated = await db.update(userProfiles)
      .set({
        status,
        verifiedBy: adminAccountId,
        verifiedAt: new Date(),
        updatedAt: new Date()
      })
      .where(eq(userProfiles.accountId, accountId))
      .returning();
      
    if (updated.length === 0) {
      throw new Error("Application not found");
    }

    return updated[0];
  }
}

export const adminService = new AdminService();
