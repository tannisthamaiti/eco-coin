import { body, handler, send } from "../common.js";

/**
 * POST /api/help-report {from, to}   (admins only)
 *
 * Asks the Help Chat backend on Hetzner for its report over those days. The
 * shared secret (HELP_REPORT_SECRET) stays in this function: the browser only
 * ever talks to this route, behind the admin login.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default handler(["POST"], "admin", async (req, res) => {
  const secret = process.env.HELP_REPORT_SECRET ?? "";
  if (!secret) return send(res, 503, { message: "The Help chat report is not set up yet (HELP_REPORT_SECRET missing in Vercel)." });
  const { from, to } = await body<{ from?: string; to?: string }>(req);
  if (!DATE.test(from ?? "") || !DATE.test(to ?? "")) return send(res, 400, { message: "Choose a start and an end date." });

  const base = (process.env.HELP_API_BASE ?? "https://upload.escache.org/ecocoin/help").replace(/\/+$/, "");
  let r: Response;
  try {
    r = await fetch(`${base}/api/help/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Report-Secret": secret },
      body: JSON.stringify({ from, to }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch {
    return send(res, 502, { message: "The Help chat server is not answering. Please try again in a minute." });
  }
  const data: any = await r.json().catch(() => ({}));
  if (r.status === 401) return send(res, 502, { message: "The Help chat server refused the report secret. Run set-report-secret.sh again, then redeploy." });
  if (!r.ok) return send(res, r.status >= 500 ? 502 : r.status, { message: data.error ?? `The Help chat server answered ${r.status}.` });
  send(res, 200, data);
});
