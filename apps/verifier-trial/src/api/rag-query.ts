import { body, handler, send } from "../common.js";

/**
 * POST /api/rag-query {query, k}   (admins only)
 *
 * Passes an admin's question to the RAG search service
 * (POST https://rag.escache.org/v1/query, Bearer key) and returns its answer
 * as it came. The RAG service takes the same key as the LLM, so this uses
 * CEREBRAS_API_KEY (already set for the verifier); RAG_API_KEY overrides it if
 * the keys are ever split. The key stays in this function: the browser only
 * ever talks to this route, behind the admin login.
 */
const MAX_QUERY = 2000;

export default handler(["POST"], "admin", async (req, res) => {
  const key = process.env.RAG_API_KEY || process.env.CEREBRAS_API_KEY || "";
  if (!key) return send(res, 503, { message: "The RAG search is not set up yet (CEREBRAS_API_KEY missing in Vercel)." });

  const { query, k } = await body<{ query?: unknown; k?: unknown }>(req);
  const q = typeof query === "string" ? query.trim() : "";
  if (!q) return send(res, 400, { message: "Type a question first." });
  if (q.length > MAX_QUERY) return send(res, 400, { message: `Keep the question under ${MAX_QUERY} characters.` });
  const n = Number(k ?? 5);
  if (!Number.isInteger(n) || n < 1 || n > 20) return send(res, 400, { message: "Number of results must be a whole number from 1 to 20." });

  const url = process.env.RAG_API_URL ?? "https://rag.escache.org/v1/query";
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "eco-coin-verifier-trial/1.0", Authorization: `Bearer ${key.trim()}` },
      body: JSON.stringify({ query: q, k: n }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch {
    return send(res, 502, { message: "The RAG search server is not answering. Please try again in a minute." });
  }
  const text = await r.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 5000) }; }
  if (!r.ok) {
    // Say what the RAG server itself said (never the key), so a refused key can
    // be told apart from a firewall block or a bad request.
    const said = data?.detail ?? data?.error ?? data?.message ?? data?.raw;
    const detail = (typeof said === "string" ? said : said ? JSON.stringify(said) : "").replace(/\s+/g, " ").slice(0, 300);
    const via = r.headers.get("cf-ray") ? " (via Cloudflare)" : "";
    const which = process.env.RAG_API_KEY ? "RAG_API_KEY" : "CEREBRAS_API_KEY";
    const hint = r.status === 401 || r.status === 403 ? ` The key sent was ${which} from Vercel.` : "";
    console.error("[rag-query]", r.status, via, detail);
    return send(res, 502, { message: `The RAG search server answered ${r.status}${via}${detail ? `: ${detail}` : "."}${hint}`, upstreamStatus: r.status });
  }
  send(res, 200, data);
});
