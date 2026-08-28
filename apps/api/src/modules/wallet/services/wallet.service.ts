import { db } from "../../../db/index.js";
import { wallets, transactions } from "../schema/wallet.schema.js";
import { users } from "../../user/schema/user.schema.js";
import { eq, and, desc, gte, lte, count } from "drizzle-orm";
import { LinkWalletDto } from "@repo/shared";
import { ApiError } from "../../../utils/api-response.js";

export class WalletService {
  async linkWallet(userId: string, data: LinkWalletDto) {
    // Check if user has at least one approved profile
    const { userProfiles } = await import('../../user/schema/profile.schema.js');
    const approvedProfiles = await db.select().from(userProfiles)
      .where(and(eq(userProfiles.userId, userId), eq(userProfiles.status, 'APPROVED')))
      .limit(1);

    if (approvedProfiles.length === 0) {
      throw new ApiError(403, "You must have at least one approved profile to create a wallet");
    }

    // Check if user already has a wallet
    const existingWallet = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    
    if (existingWallet.length > 0) {
      // For stage 1, 1 user = 1 wallet. If they retry linking the exact same wallet, return it.
      if (existingWallet[0]!.address === data.walletAddress) {
        return existingWallet[0];
      }
      throw new ApiError(400, "User already has a wallet linked");
    }

    // Check if address is already linked to another user
    const addressCheck = await db.select().from(wallets).where(eq(wallets.address, data.walletAddress)).limit(1);
    if (addressCheck.length > 0) {
      throw new ApiError(400, "This wallet address is already linked to an account");
    }

    // Insert new wallet
    const newWallet = await db.insert(wallets).values({
      userId,
      address: data.walletAddress,
      privyUserId: data.privyUserId
    }).returning();

    // Update user's email if provided and not already set
    if (data.email) {
      const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (user.length > 0 && !user[0]!.email) {
        await db.update(users)
          .set({ email: data.email, updatedAt: new Date() })
          .where(eq(users.id, userId));
      }
    }

    return newWallet[0];
  }

  async getWalletByUserId(userId: string) {
    const wallet = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    if (wallet.length === 0) {
      throw new ApiError(404, "Wallet not found");
    }
    return wallet[0]!;
  }

  async getWalletBalance(userId: string) {
    const wallet = await this.getWalletByUserId(userId);
    const { blockchainService } = await import("./blockchain.service.js");
    const balance = await blockchainService.getBalance(wallet.address);
    return { balance };
  }

  async getMyTransactions(userId: string, query: any) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const offset = (page - 1) * limit;

    const conditions = [eq(transactions.userId, userId)];

    if (query.startDate) {
      conditions.push(gte(transactions.createdAt, new Date(query.startDate)));
    }
    
    if (query.endDate) {
      conditions.push(lte(transactions.createdAt, new Date(query.endDate)));
    }

    const [totalRes] = await db
      .select({ count: count() })
      .from(transactions)
      .where(and(...conditions));

    const total = totalRes?.count ?? 0;

    const dataRows = await db
      .select()
      .from(transactions)
      .where(and(...conditions))
      .orderBy(desc(transactions.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      data: dataRows.map(row => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      meta: {
        total: Number(total),
        page,
        limit,
        totalPages: Math.ceil(Number(total) / limit)
      }
    };
  }
}

export const walletService = new WalletService();
