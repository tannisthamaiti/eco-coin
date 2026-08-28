export interface VoteCalculationStrategy {
  identifier: string;
  name: string;
  calculateResults(pollId: string): Promise<Record<string, number>>;
}
