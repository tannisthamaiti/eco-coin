import crypto from "crypto";
import { WorkerResultSchema } from "@repo/shared";
import { claimForWorker, finishFromWorker } from "../../../api/src/modules/recitation/services/recitation.service.js";
import { body, handler, query, send, type Req } from "../common.js";
import { setupRecitation } from "../recitation.js";

/**
 * The Hetzner recitation checker's two calls. vercel.json maps the paths the
 * worker already uses onto this function, so the worker is unchanged:
 *
 *   POST /api/v1/recitations/worker/claim        -> ?action=claim        { success, data: job | null }
 *   POST /api/v1/recitations/worker/:id/result   -> ?action=result&id=   { success, data: { status } }
 *
 * Auth: Bearer RECITATION_WORKER_SECRET (32+ characters), the same value as in
 * the worker's env file. Without it these calls are off. Not a user login.
 */
function isWorker(req: Req): boolean {
  const secret = process.env.RECITATION_WORKER_SECRET ?? "";
  if (secret.length < 32) return false;
  const header = String(req.headers.authorization ?? "");
  const a = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default handler(["POST"], "public", async (req, res) => {
  if ((process.env.RECITATION_WORKER_SECRET ?? "").length < 32) {
    return send(res, 503, { success: false, message: "The recitation checker is not set up on this server." });
  }
  if (!isWorker(req)) return send(res, 401, { success: false, message: "Not the recitation checker." });
  setupRecitation();
  const action = query(req, "action");
  if (action === "claim") return send(res, 200, { success: true, data: await claimForWorker() });
  if (action === "result") {
    const data = WorkerResultSchema.parse(await body(req));
    return send(res, 200, { success: true, data: await finishFromWorker(query(req, "id"), data) });
  }
  send(res, 400, { success: false, message: "Use action=claim or action=result." });
});
