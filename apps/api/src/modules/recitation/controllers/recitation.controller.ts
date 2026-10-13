import { Request, Response, NextFunction } from "express";
import {
  RECITATION_STATUSES,
  ReviewRecitationSchema,
  SubmitRecitationSchema,
  WorkerResultSchema,
  type RecitationStatus,
} from "@repo/shared";
import {
  claimForWorker,
  finishFromWorker,
  getRecitation,
  myRecitations,
  recitationQueue,
  reviewRecitation,
  startRecitation,
  submitRecitation,
} from "../services/recitation.service.js";

const userIdOf = (req: Request): string => (req as any).user.userId;

export const start = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await startRecitation(userIdOf(req)) });
  } catch (error) {
    next(error);
  }
};

export const submit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = SubmitRecitationSchema.parse(req.body);
    res.json({ success: true, data: await submitRecitation(userIdOf(req), String(req.params.id), data) });
  } catch (error) {
    next(error);
  }
};

export const mine = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await myRecitations(userIdOf(req)) });
  } catch (error) {
    next(error);
  }
};

export const getOne = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getRecitation(userIdOf(req), String(req.params.id)) });
  } catch (error) {
    next(error);
  }
};

export const queue = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const asked = String(req.query.status ?? "").split(",").filter(Boolean);
    const statuses = asked.filter((s): s is RecitationStatus => (RECITATION_STATUSES as readonly string[]).includes(s));
    res.json({ success: true, data: await recitationQueue(statuses.length ? statuses : undefined) });
  } catch (error) {
    next(error);
  }
};

export const workerClaim = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await claimForWorker() });
  } catch (error) {
    next(error);
  }
};

export const workerResult = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = WorkerResultSchema.parse(req.body);
    res.json({ success: true, data: await finishFromWorker(String(req.params.id), data) });
  } catch (error) {
    next(error);
  }
};

export const review = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = ReviewRecitationSchema.parse(req.body);
    res.json({ success: true, data: await reviewRecitation(userIdOf(req), String(req.params.id), data) });
  } catch (error) {
    next(error);
  }
};
