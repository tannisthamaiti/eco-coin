import { TEMPLATE, handler, query, send, setup, userIdOf } from "../common.js";

/** GET /api/status?version=v1&eventId=evt1&participationId=part1&seqNum=1   (the logged-in user's own submissions) */
export default handler(["GET"], "login", async (req, res, ctx) => {
  const { verifier } = setup();
  const result = await verifier.status(
    userIdOf(ctx), TEMPLATE, query(req, "version") || "v1", query(req, "eventId"), query(req, "participationId"), Number(query(req, "seqNum")),
  );
  if (result.status === "checking") await verifier.idle(); // a retry may have started
  send(res, 200, result);
});
