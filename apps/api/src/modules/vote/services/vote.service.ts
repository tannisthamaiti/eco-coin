import { db } from "../../../db/index.js";
import { polls, pollChoices, pollVotes } from "../schema/vote.schema.js";
import { eq, and, desc, inArray } from "drizzle-orm";
import { getAvailableStrategies, getVoteStrategy } from "../strategies/strategy.registry.js";
import { ApiError } from "../../../utils/api-response.js";

export class VoteService {
  
  getMechanisms() {
    return getAvailableStrategies();
  }

  async createPoll(adminId: string, data: { title: string, description?: string, calculationType: string, endTime?: string, choices: string[] }) {
    if (!getVoteStrategy(data.calculationType)) {
      throw new ApiError(400, "Invalid calculation type");
    }
    
    if (!data.choices || data.choices.length < 2) {
      throw new ApiError(400, "Poll must have at least 2 choices");
    }

    return await db.transaction(async (tx) => {
      const [newPoll] = await tx.insert(polls).values({
        title: data.title,
        description: data.description,
        adminId,
        calculationType: data.calculationType,
        endTime: data.endTime ? new Date(data.endTime) : null,
        status: 'DRAFT'
      }).returning();
      
      if (!newPoll) throw new ApiError(500, "Failed to create poll");

      const choiceInserts = data.choices.map(text => ({
        pollId: newPoll.id,
        text
      }));

      const insertedChoices = await tx.insert(pollChoices).values(choiceInserts).returning();

      return {
        ...newPoll,
        choices: insertedChoices
      };
    });
  }

  async getPolls(isAdmin: boolean, query: any) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const offset = (page - 1) * limit;

    const conditions: any[] = [];
    
    // Status Filter
    if (query.status) {
      const statuses = Array.isArray(query.status) ? query.status : query.status.split(',');
      if (!isAdmin) {
        // Users cannot see DRAFT
        conditions.push(inArray(polls.status, statuses.filter((s: string) => s !== 'DRAFT')));
      } else {
        conditions.push(inArray(polls.status, statuses));
      }
    } else if (!isAdmin) {
      conditions.push(inArray(polls.status, ['ACTIVE', 'COUNTING', 'COMPLETED']));
    }

    // Search Filter
    if (query.search) {
      const { ilike } = await import('drizzle-orm');
      conditions.push(ilike(polls.title, `%${query.search}%`));
    }

    // Date Range Filter
    if (query.startDate) {
      const { gte } = await import('drizzle-orm');
      conditions.push(gte(polls.createdAt, new Date(query.startDate)));
    }
    if (query.endDate) {
      const { lte } = await import('drizzle-orm');
      conditions.push(lte(polls.createdAt, new Date(query.endDate)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const { sql } = await import('drizzle-orm');
    
    const [totalCount] = await db.select({ count: sql<number>`count(*)` }).from(polls).where(whereClause);
    
    const activePolls = await db.select()
      .from(polls)
      .where(whereClause)
      .orderBy(desc(polls.createdAt))
      .limit(limit)
      .offset(offset);
    
    const pollIds = activePolls.map(p => p.id);
    let allChoices: any[] = [];
    if (pollIds.length > 0) {
      allChoices = await db.select().from(pollChoices).where(inArray(pollChoices.pollId, pollIds));
    }
    
    return {
      data: activePolls.map(poll => ({
        ...poll,
        choices: allChoices.filter(c => c.pollId === poll.id)
      })),
      meta: {
        total: Number(totalCount?.count),
        page,
        limit,
        totalPages: Math.ceil(Number(totalCount?.count) / limit)
      }
    };
  }

  async getPoll(pollId: string, userId: string) {
    const { eq, and } = await import('drizzle-orm');
    
    const [poll] = await db.select().from(polls).where(eq(polls.id, pollId));
    if (!poll) throw new ApiError(404, "Poll not found");

    const choices = await db.select().from(pollChoices).where(eq(pollChoices.pollId, pollId));
    
    // Check if the current user has already voted
    const [userVote] = await db.select().from(pollVotes).where(
      and(eq(pollVotes.pollId, pollId), eq(pollVotes.userId, userId))
    );

    return {
      ...poll,
      choices,
      userVote: userVote ? userVote.choiceId : null
    };
  }

  async castVote(userId: string, pollId: string, choiceId: string) {
    const [poll] = await db.select().from(polls).where(eq(polls.id, pollId));
    if (!poll) throw new ApiError(404, "Poll not found");
    if (poll.status !== 'ACTIVE') throw new ApiError(400, "Poll is not active");

    const [choice] = await db.select().from(pollChoices).where(and(eq(pollChoices.id, choiceId), eq(pollChoices.pollId, pollId)));
    if (!choice) throw new ApiError(404, "Invalid choice for this poll");

    try {
      await db.insert(pollVotes).values({
        pollId,
        userId,
        choiceId
      });
      return { success: true, message: "Vote cast successfully" };
    } catch (err: any) {
      // Postgres unique violation
      if (err.code === '23505') {
        throw new ApiError(400, "You have already voted on this poll");
      }
      throw err;
    }
  }

  async closePoll(pollId: string) {
    const [poll] = await db.select().from(polls).where(eq(polls.id, pollId));
    if (!poll) throw new ApiError(404, "Poll not found");
    if (poll.status === 'COMPLETED') throw new ApiError(400, "Poll is already completed");

    // Move to counting
    await db.update(polls).set({ status: 'COUNTING', updatedAt: new Date() }).where(eq(polls.id, pollId));
    
    // In a real production system, this would be pushed to a background worker.
    // For this prototype, we'll process it asynchronously but immediately.
    this.processCounting(pollId, poll.calculationType).catch(err => {
      console.error(`Error processing poll ${pollId}:`, err);
    });

    return { success: true, message: "Poll closed and counting started" };
  }

  async activatePoll(pollId: string) {
    const [poll] = await db.select().from(polls).where(eq(polls.id, pollId));
    if (!poll) throw new ApiError(404, "Poll not found");
    if (poll.status !== 'DRAFT') throw new ApiError(400, "Only draft polls can be activated");

    await db.update(polls).set({ status: 'ACTIVE', updatedAt: new Date() }).where(eq(polls.id, pollId));
    return { success: true, message: "Poll activated successfully" };
  }

  private async processCounting(pollId: string, calculationType: string) {
    console.log(`[VoteService] Started counting for poll ${pollId} using ${calculationType}`);
    
    const strategy = getVoteStrategy(calculationType);
    if (!strategy) {
      console.error(`Strategy ${calculationType} not found for poll ${pollId}`);
      return;
    }

    try {
      const results = await strategy.calculateResults(pollId);
      
      await db.update(polls)
        .set({ 
          status: 'COMPLETED', 
          results, 
          updatedAt: new Date() 
        })
        .where(eq(polls.id, pollId));
        
      console.log(`[VoteService] Finished counting for poll ${pollId}`, results);
    } catch (err) {
      console.error(`[VoteService] Error calculating results for poll ${pollId}`, err);
    }
  }

}

export const voteService = new VoteService();
