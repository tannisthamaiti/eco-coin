import { Request, Response, NextFunction } from "express";
import { checkRound } from "./verification.service.js";

/**
 * Admin only: what the verification checks found for one round.
 *
 * Runs any check that has not produced a final answer yet, so the first call
 * for a fresh round can take seconds while a video is measured or a model
 * answers.
 */
export async function getRoundChecks(req: Request, res: Response, next: NextFunction) {
  try {
    const report = await checkRound(String(req.params.roundId));
    res.status(200).json({ success: true, data: report });
  } catch (error) {
    next(error);
  }
}
