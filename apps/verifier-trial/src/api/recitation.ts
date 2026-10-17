import { ReviewRecitationSchema, SubmitRecitationSchema } from "@repo/shared";
import {
  getRecitation, myRecitations, recitationQueue, reviewRecitation, startRecitation, submitRecitation,
} from "../../../api/src/modules/recitation/services/recitation.service.js";
import { body, handler, query, send, userIdOf } from "../common.js";
import { setupRecitation } from "../recitation.js";

/**
 * Paani Baawni recitation, for users and officers. The checking itself runs on
 * Hetzner (apps/recitation-worker), through /api/recitation-worker.
 *
 *   POST /api/recitation?action=start                    a new attempt (or the open one): 8 random stanzas
 *   POST /api/recitation?action=submit&id=ID  { clips: [ { stanza, key } ] }   one uploaded clip per stanza
 *   GET  /api/recitation?action=mine                     the user's last 10 attempts
 *   GET  /api/recitation?id=ID                           one attempt
 *   GET  /api/recitation?action=queue                    admin: waiting for an officer, with signed clip links
 *   POST /api/recitation?action=review&id=ID  { decision: APPROVED|REJECTED, reason? }   admin, once
 */
export default handler(["GET", "POST"], "login", async (req, res, ctx) => {
  setupRecitation();
  const user = userIdOf(ctx);
  const action = query(req, "action");
  const id = query(req, "id");
  const admin = ctx.session!.role === "admin";

  if (req.method === "GET") {
    if (action === "mine") return send(res, 200, await myRecitations(user));
    if (action === "queue") {
      if (!admin) return send(res, 403, { message: "Only an admin can do this." });
      const statuses = query(req, "status").split(",").filter(Boolean) as any[];
      return send(res, 200, await recitationQueue(statuses.length ? statuses : undefined));
    }
    if (id) return send(res, 200, await getRecitation(user, id));
    return send(res, 400, { message: "Use action=mine, action=queue or id=." });
  }

  if (action === "start") return send(res, 200, await startRecitation(user));
  if (action === "submit") return send(res, 200, await submitRecitation(user, id, SubmitRecitationSchema.parse(await body(req))));
  if (action === "review") {
    if (!admin) return send(res, 403, { message: "Only an admin can do this." });
    return send(res, 200, await reviewRecitation(user, id, ReviewRecitationSchema.parse(await body(req))));
  }
  send(res, 400, { message: "Use action=start, submit or review." });
});
