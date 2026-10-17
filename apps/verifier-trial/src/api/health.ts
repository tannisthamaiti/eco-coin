import { config, handler, send } from "../common.js";

/** GET /api/health: which settings are present (never their values). */
export default handler(["GET"], async (_req, res) => {
  send(res, 200, config());
});
