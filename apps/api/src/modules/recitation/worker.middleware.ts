import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import { ApiError } from "../../utils/api-response.js";

/**
 * The background checker authenticates with a shared secret, not a user JWT:
 * it is a server process, not a person. RECITATION_WORKER_SECRET must be set in
 * both the API's and the worker's environment. Without it these routes are off.
 */
export const requireWorker = (req: Request, _res: Response, next: NextFunction) => {
  const secret = process.env.RECITATION_WORKER_SECRET;
  if (!secret || secret.length < 32) {
    return next(new ApiError(503, "The recitation checker is not set up on this server."));
  }
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return next(new ApiError(401, "Not the recitation checker."));
  }
  next();
};
