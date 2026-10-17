import { body, handler, query, send } from "../common.js";
import { checkLogin, clearSession, issueSession, readSession } from "../auth.js";

/**
 *   POST /api/login                     { username, password }  ->  { username, role }
 *   POST /api/login?action=logout
 *   GET  /api/login                     who is logged in (or 401)
 */
export default handler(["GET", "POST"], "public", async (req, res) => {
  if (req.method === "GET") {
    const s = readSession(req);
    return s ? send(res, 200, { username: s.u, role: s.role }) : send(res, 401, { message: "Not logged in." });
  }
  if (query(req, "action") === "logout") {
    clearSession(res);
    return send(res, 200, { ok: true });
  }
  const { username, password } = await body<{ username?: string; password?: string }>(req);
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return send(res, 400, { message: "Enter your username and password." });
  }
  const acc = checkLogin(username.trim(), password);
  if (!acc) {
    await new Promise((r) => setTimeout(r, 400)); // slows down password guessing
    return send(res, 401, { message: "That username and password do not match." });
  }
  issueSession(res, acc);
  send(res, 200, { username: acc.username, role: acc.role });
});
