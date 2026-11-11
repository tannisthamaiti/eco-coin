import crypto from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { chatTurn } from "./chat";
import { config } from "./config";
import type { Llm } from "./llm";
import { buildReport } from "./report";
import { fileLog, langOf, Q_MAX, REPLY_MAX, type TurnLog } from "./turn-log";
import { loadHelpPages } from "./tools/help-pages";

/** Fixed-window count per IP. In memory: one process, and a restart forgives. */
export function rateLimiter(perHour: number, now = () => Date.now()) {
  const hits = new Map<string, { start: number; n: number }>();
  return (ip: string): boolean => {
    const t = now();
    const h = hits.get(ip);
    if (!h || t - h.start > 3_600_000) {
      hits.set(ip, { start: t, n: 1 });
      if (hits.size > 10_000) for (const [k, v] of hits) if (t - v.start > 3_600_000) hits.delete(k);
      return true;
    }
    h.n += 1;
    return h.n <= perHour;
  };
}

/** Constant-time compare, so the secret cannot be guessed a character at a time. */
function secretMatches(given: string, expected: string): boolean {
  if (expected.length < 24) return false;
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const isLocal = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

export function createApp(opts: { llm?: Llm; perHour?: number; log?: TurnLog | null; reportSecret?: string } = {}) {
  const app = new Hono();
  const allow = rateLimiter(opts.perHour ?? config.ratePerHour);
  const log = opts.log !== undefined ? opts.log : config.logDir === "off" ? null : fileLog(config.logDir, config.logMonths);
  const reportSecret = opts.reportSecret ?? config.reportSecret;

  app.use("/api/help/*", cors({
    origin: (o) => (o && (config.allowedOrigins.includes(o) || isLocal(o)) ? o : null),
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: 3600,
  }));

  app.get("/api/help/health", (c) =>
    c.json({ ok: true, model: config.model, llm_configured: Boolean(config.cerebrasKey), help_pages: loadHelpPages().length }));

  app.post("/api/help/chat", async (c) => {
    // nginx sets X-Real-IP; the socket address is always the proxy.
    const ip = c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (!allow(ip)) return c.json({ error: "Too many questions for now. Please try again in an hour." }, 429);

    let body: any;
    try { body = await c.req.json(); } catch { return c.json({ error: "Send JSON." }, 400); }
    const messages = Array.isArray(body?.messages)
      ? body.messages
          .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string" && m.content.trim())
          .slice(-10)
      : [];
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return c.json({ error: "messages must end with a user message." }, 400);
    }
    const auth = c.req.header("authorization") ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    const lang = typeof body.lang === "string" ? body.lang : undefined;
    const { out, outcome } = await chatTurn({
      messages,
      screen: typeof body.screen === "string" ? body.screen : undefined,
      lang,
      token,
    }, opts.llm);
    const q = String(messages[messages.length - 1].content);
    log?.add({
      at: new Date().toISOString(), q: q.slice(0, Q_MAX), helper: out.helper, tools: out.tools_used,
      lang: langOf(lang, q), outcome, reply: out.reply.slice(0, REPLY_MAX),
    });
    return c.json(out);
  });

  // Admin report over the private log. Called server-to-server (the verifier
  // app's /api/help-report) with the shared secret; never from a browser.
  app.post("/api/help/report", async (c) => {
    if (!log || !reportSecret) return c.json({ error: "The report is not set up on this server." }, 503);
    if (!secretMatches(c.req.header("x-report-secret") ?? "", reportSecret)) return c.json({ error: "Not allowed." }, 401);
    let body: any;
    try { body = await c.req.json(); } catch { return c.json({ error: "Send JSON." }, 400); }
    try {
      return c.json(await buildReport(log, body?.from, body?.to, opts.llm));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  return app;
}
