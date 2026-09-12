import { Request, Response, NextFunction } from "express";
import { checkRoundWithin } from "./verification.service.js";

/**
 * How long the reviewer's request waits for checks before answering with what
 * is stored so far. Under the phone's request timeout, with room to spare.
 */
const WAIT_MS = 8_000;

/**
 * Admin only: what the verification checks found for one round.
 *
 * Runs any check without a final answer. If that takes longer than WAIT_MS,
 * answers with the findings stored so far, marked as running, and the screen
 * polls until the run has stored the rest.
 */
export async function getRoundChecks(req: Request, res: Response, next: NextFunction) {
  try {
    const report = await checkRoundWithin(String(req.params.roundId), WAIT_MS);
    res.status(200).json({ success: true, data: report });
  } catch (error) {
    next(error);
  }
}
