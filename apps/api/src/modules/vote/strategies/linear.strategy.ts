import { VoteCalculationStrategy } from "./vote-strategy.interface.js";
import { db } from "../../../db/index.js";
import { pollVotes } from "../schema/vote.schema.js";
import { eq, sql } from "drizzle-orm";

export class LinearVoteStrategy implements VoteCalculationStrategy {
  identifier = 'LINEAR';
  name = '1 Person = 1 Vote';

  async calculateResults(pollId: string): Promise<Record<string, number>> {
    // Count rows per choiceId
    const counts = await db
      .select({
        choiceId: pollVotes.choiceId,
        count: sql<number>`count(*)`.mapWith(Number)
      })
      .from(pollVotes)
      .where(eq(pollVotes.pollId, pollId))
      .groupBy(pollVotes.choiceId);

    const results: Record<string, number> = {};
    for (const row of counts) {
      results[row.choiceId] = row.count;
    }
    return results;
  }
}
