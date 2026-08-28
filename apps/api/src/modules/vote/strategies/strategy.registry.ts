import { VoteCalculationStrategy } from "./vote-strategy.interface.js";
import { LinearVoteStrategy } from "./linear.strategy.js";
import { WeightedVoteStrategy } from "./weighted.strategy.js";

export const voteStrategies: Record<string, VoteCalculationStrategy> = {
  'LINEAR': new LinearVoteStrategy(),
  'WEIGHTED': new WeightedVoteStrategy()
};

export const getVoteStrategy = (identifier: string): VoteCalculationStrategy | undefined => {
  return voteStrategies[identifier];
};

export const getAvailableStrategies = () => {
  return Object.values(voteStrategies).map(strategy => ({
    id: strategy.identifier,
    name: strategy.name
  }));
};
