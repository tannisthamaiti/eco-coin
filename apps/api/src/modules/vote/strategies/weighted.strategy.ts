import { VoteCalculationStrategy } from "./vote-strategy.interface.js";
import { db } from "../../../db/index.js";
import { pollVotes } from "../schema/vote.schema.js";
import { wallets } from "../../wallet/schema/wallet.schema.js";
import { eq } from "drizzle-orm";
import { blockchainService } from "../../wallet/services/blockchain.service.js";

export class WeightedVoteStrategy implements VoteCalculationStrategy {
  identifier = 'WEIGHTED';
  name = 'Token Weighted';

  async calculateResults(pollId: string): Promise<Record<string, number>> {
    const votes = await db
      .select({
        choiceId: pollVotes.choiceId,
        userId: pollVotes.userId,
        address: wallets.address
      })
      .from(pollVotes)
      .leftJoin(wallets, eq(pollVotes.userId, wallets.userId))
      .where(eq(pollVotes.pollId, pollId));

    const results: Record<string, number> = {};

    await Promise.all(votes.map(async (vote) => {
      let weight = 0;
      if (vote.address) {
        try {
          const balanceStr = await blockchainService.getBalance(vote.address);
          weight = Number(balanceStr);
        } catch (err) {
          console.error(`Failed to fetch balance for address ${vote.address}`, err);
        }
      }
      
      if (typeof results[vote.choiceId] !== 'number') {
        results[vote.choiceId] = 0;
      }
      results[vote.choiceId] = (results[vote.choiceId] as number) + weight;
    }));

    return results;
  }
}
