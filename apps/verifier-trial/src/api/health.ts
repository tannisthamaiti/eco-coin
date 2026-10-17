import { config, handler, send } from "../common.js";

/** GET /api/health: which settings are present (never their values). Public, so the login page can say what is missing. */
export default handler(["GET"], "public", async (_req, res) => {
  send(res, 200, config());
});
