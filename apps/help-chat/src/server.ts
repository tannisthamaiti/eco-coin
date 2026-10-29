import { Hono } from "hono";
import { cors } from "hono/cors";
import { chat } from "./chat";
import { config } from "./config";
import type { Llm } from "./llm";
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

const isLocal = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

export function createApp(opts: { llm?: Llm; perHour?: number } = {}) {
  const app = new Hono();
  const allow = rateLimiter(opts.perHour ?? config.ratePerHour);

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
    const out = await chat({
      messages,
      screen: typeof body.screen === "string" ? body.screen : undefined,
      lang: typeof body.lang === "string" ? body.lang : undefined,
      token,
    }, opts.llm);
    return c.json(out);
  });

  return app;
}
