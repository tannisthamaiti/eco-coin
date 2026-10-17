import { TEMPLATE, TRIAL_USER, handler, query, send, setup } from "../common.js";

/** GET /api/status?version=v1&participationId=part1&seqNum=1 */
export default handler(["GET"], async (req, res) => {
  const { verifier } = setup();
  const result = await verifier.status(
    TRIAL_USER, TEMPLATE, query(req, "version") || "v1", query(req, "participationId"), Number(query(req, "seqNum")),
  );
  if (result.status === "checking") await verifier.idle(); // a retry may have started
  send(res, 200, result);
});
