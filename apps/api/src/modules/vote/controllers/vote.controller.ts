import { Request, Response, NextFunction } from "express";
import { voteService } from "../services/vote.service.js";
import { CreatePollSchema, CastVoteSchema } from "@repo/shared";
import { ApiError } from "../../../utils/api-response.js";

export const getMechanisms = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mechanisms = await voteService.getMechanisms();
    res.json({ success: true, data: mechanisms });
  } catch (error) {
    next(error);
  }
};

export const createPoll = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const adminId = (req as any).user.userId; // From AuthGuard
    const data = CreatePollSchema.parse(req.body);
    const poll = await voteService.createPoll(adminId, data);
    res.json({ success: true, data: poll });
  } catch (error) {
    next(error);
  }
};

export const getActivePolls = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user?.userId; // From AuthGuard
    let isAdmin = false;
    
    if (userId && req.query.profileId) {
      const { db } = await import('../../../db/index.js');
      const { userProfiles } = await import('../../user/schema/profile.schema.js');
      const { eq, and } = await import('drizzle-orm');
      
      const profiles = await db.select().from(userProfiles).where(
        and(
          eq(userProfiles.userId, userId),
          eq(userProfiles.accountId, req.query.profileId as string),
          eq(userProfiles.role, 'ADMIN')
        )
      ).limit(1);
      
      isAdmin = profiles.length > 0;
    }

    const polls = await voteService.getPolls(isAdmin, req.query);
    res.json({ success: true, ...polls });
  } catch (error) {
    next(error);
  }
};

export const getPoll = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user.userId;
    const pollId = req.params.id as string;
    const poll = await voteService.getPoll(pollId, userId);
    res.json({ success: true, data: poll });
  } catch (error) {
    next(error);
  }
};

export const castVote = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user.userId; // From AuthGuard
    const pollId = req.params.id as string;
    const { choiceId } = CastVoteSchema.parse(req.body);
    const result = await voteService.castVote(userId, pollId, choiceId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const activatePoll = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pollId = req.params.id as string;
    const result = await voteService.activatePoll(pollId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const closePoll = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pollId = req.params.id as string;
    const result = await voteService.closePoll(pollId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};
