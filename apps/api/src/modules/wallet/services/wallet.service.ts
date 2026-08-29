import { db } from "../../../db/index.js";
import { wallets, transactions } from "../schema/wallet.schema.js";
import { users } from "../../user/schema/user.schema.js";
import { eq, and, desc, gte, lte, count, ne, sql } from "drizzle-orm";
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

  /**
   * The balance as the DATABASE records it, not as the chain does.
   *
   * This used to require a linked Privy wallet and then ask the blockchain.
   * Two consequences, both visible in the app: a household with no wallet got a
   * 404 and saw the "Setup Wallet" gate instead of anything they had earned,
   * and -- worse -- rewards are written as PENDING and only flipped to
   * COMPLETED once a mint succeeds, so with no wallet anywhere in the system
   * EVERY credit stayed PENDING and the chain balance was zero. The tokens were
   * in the ledger the whole time; nothing showed them.
   *
   * PENDING is counted. A reward that has been approved by an officer is earned
   * whether or not it has been minted -- the mint is a later, separate step, and
   * treating "not yet on chain" as "not yet earned" is what hid the credits.
   * FAILED is excluded: that is a reward that did not happen.
   */
  async getWalletBalance(userId: string) {
    const [row] = await db
      .select({
        credited: sql<number>`coalesce(sum(case when ${transactions.type} = 'CREDIT'  then ${transactions.amount} else 0 end), 0)::int`,
        debited:  sql<number>`coalesce(sum(case when ${transactions.type} = 'DEBIT'   then ${transactions.amount} else 0 end), 0)::int`,
        pending:  sql<number>`coalesce(sum(case when ${transactions.status} = 'PENDING' then ${transactions.amount} else 0 end), 0)::int`,
      })
      .from(transactions)
      .where(and(eq(transactions.userId, userId), ne(transactions.status, 'FAILED')));

    const credited = Number(row?.credited ?? 0);
    const debited = Number(row?.debited ?? 0);

    return {
      balance: String(credited - debited),
      // Broken out so the app can say "6 of these are not yet on chain" rather
      // than quietly presenting an unminted balance as a settled one.
      pendingOnChain: Number(row?.pending ?? 0),
      source: 'ledger' as const,
    };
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
