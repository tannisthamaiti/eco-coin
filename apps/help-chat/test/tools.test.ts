import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { chat } from "../src/chat";
import type { Llm, LlmRequest } from "../src/llm";
import { createApp, rateLimiter } from "../src/server";
import { runTool } from "../src/tools";
import { compact } from "../src/tools/ecocoin-api";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

type Seen = { url: string; method: string; auth: string | null };
function mockFetch(routes: Record<string, unknown | ((url: string) => Response)>, seen: Seen[] = []) {
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    seen.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization") });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response("not found", { status: 404 });
    const r = routes[key];
    return typeof r === "function" ? (r as (u: string) => Response)(url) : Response.json(r);
  }) as typeof fetch;
  return seen;
}

test("search_help finds the upload page", async () => {
  const r: any = await runTool("search_help", JSON.stringify({ query: "upload tree photo video" }), {});
  assert.equal(r.pages[0].page, "uploads");
});

test("reward_rules: a tree is a token, not currency; electricity is 5 units per active tree", async () => {
  const r: any = await runTool("reward_rules", "{}", {});
  const tree = r.activities.find((a: any) => a.activity === "Tree plantation");
  assert.match(tree.gives, /1 token per tree/);
  assert.match(r.activities.find((a: any) => a.activity === "Waste disposal").gives, /Rainbow Currency/);
  const elec = r.benefits_per_active_tree.find((b: any) => b.benefit === "Free electricity");
  assert.match(elec.rule, /^5 units/);
  assert.equal(elec.available_now, true);
});

test("account tools need a sign-in and make no request without one", async () => {
  const seen = mockFetch({});
  const r: any = await runTool("my_balance", "{}", {});
  assert.equal(r.reason, "not_signed_in");
  assert.equal(seen.length, 0);
});

test("account tools forward the user's own token with GET only", async () => {
  const seen = mockFetch({ "/wallets/me/balance": { data: { balance: 120, currency: "RAINBOW" } } });
  const r: any = await runTool("my_balance", "{}", { token: "user-jwt" });
  assert.equal(r.balance, 120);
  assert.equal(seen[0]!.auth, "Bearer user-jwt");
  assert.ok(seen.every((s) => s.method === "GET"));
});

test("API or database down reads as unavailable, not a crash", async () => {
  mockFetch({ "/wallets/me": () => new Response("db down", { status: 503 }) });
  const r: any = await runTool("my_transactions", "{}", { token: "t" });
  assert.equal(r.reason, "unavailable");
  globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  assert.equal(((await runTool("my_trees", "{}", { token: "t" })) as any).reason, "unavailable");
});

test("expired sign-in is reported as such", async () => {
  mockFetch({ "/activities/tokens/my": () => new Response("no", { status: 401 }) });
  assert.equal(((await runTool("my_trees", "{}", { token: "old" })) as any).reason, "session_expired");
});

test("event_rewards reads per-event rewards from each event", async () => {
  mockFetch({
    "/events/public?": { success: true, data: [{ id: "e1", title: "Clean village", activityTypeIdentifier: "WASTE_DISPOSAL", endDate: null }] },
    "/events/public/e1": { success: true, data: { creationData: { rewards: { rainbow: 100 } } } },
  });
  const r: any = await runTool("event_rewards", "{}", { token: "t" });
  assert.deepEqual(r.events[0].rewards_set_by_organiser, { rainbow: 100 });
  assert.equal(r.events[0].pays_currency, true);
});

test("my_submissions summarises rounds and drops media links", async () => {
  mockFetch({
    "/participations/my?": { success: true, data: [{ participationId: "p1", eventTitle: "Plant drive", activityTypeIdentifier: "TREE_PLANTATION" }] },
    "/participations/my/p1/submissions": {
      success: true,
      data: [{ name: "Mango", status: "PENDING", history: [{ submittedAt: "2026-10-01", status: "PENDING", data: {}, verifierResponse: { note: "waiting for officer", videoUrl: "https://x" } }] }],
    },
  });
  const r: any = await runTool("my_submissions", "{}", { token: "t" });
  const round = r.events[0].submissions[0].rounds[0];
  assert.equal(round.status, "PENDING");
  assert.deepEqual(round.checks, { note: "waiting for officer" });
});

test("compact keeps tree tokens but drops credentials", () => {
  assert.deepEqual(compact({ activeTokens: 3, token: "jwt", accessToken: "x", photoUrl: "u" }), { activeTokens: 3 });
});

test("chat runs tool rounds, then answers", async () => {
  const calls: LlmRequest[] = [];
  const llm: Llm = async (req) => {
    calls.push(req);
    if (calls.length === 1) {
      return { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "search_help", arguments: '{"query":"upload photo"}' } }] };
    }
    return { content: "Open Activity, tap your event, then Submit New Round." };
  };
  const out = await chat({ messages: [{ role: "user", content: "How do I upload my tree photo?" }] }, llm);
  assert.equal(out.helper, "guide");
  assert.deepEqual(out.tools_used, ["search_help"]);
  assert.match(out.reply, /Submit New Round/);
  assert.equal(out.link?.screen, "/activity");
  assert.ok(calls[1]!.messages.some((m) => m.role === "tool"));
});

test("chat stops after 3 tool rounds and forces an answer", async () => {
  const reqs: LlmRequest[] = [];
  const llm: Llm = async (req) => {
    reqs.push(req);
    if (req.toolChoice === "none") return { content: "Here is what I found." };
    return { content: null, tool_calls: [{ id: `c${reqs.length}`, type: "function", function: { name: "reward_rules", arguments: "{}" } }] };
  };
  const out = await chat({ messages: [{ role: "user", content: "How many coins can I get?" }] }, llm);
  assert.equal(out.helper, "rewards");
  assert.equal(reqs.length, 4);
  assert.equal(out.reply, "Here is what I found.");
});

test("chat refuses tools outside the helper", async () => {
  let n = 0;
  const llm: Llm = async (req) => {
    n++;
    if (n === 1) return { content: null, tool_calls: [{ id: "x", type: "function", function: { name: "my_balance", arguments: "{}" } }] };
    const tool = req.messages.find((m) => m.role === "tool") as any;
    assert.match(tool.content, /not available/);
    return { content: "ok" };
  };
  const out = await chat({ messages: [{ role: "user", content: "How do I upload my tree photo?" }], token: "t" }, llm);
  assert.deepEqual(out.tools_used, []);
});

test("LLM down: the closest help page is returned instead of an error", async () => {
  const llm: Llm = async () => { throw new Error("timeout"); };
  const out = await chat({ messages: [{ role: "user", content: "How do I upload my tree photo?" }] }, llm);
  assert.match(out.reply, /busy right now/);
  assert.match(out.reply, /Uploading/);
});

test("rate limiter allows N per hour per IP", () => {
  let t = 0;
  const allow = rateLimiter(2, () => t);
  assert.ok(allow("a") && allow("a"));
  assert.equal(allow("a"), false);
  assert.ok(allow("b"));
  t = 3_600_001;
  assert.ok(allow("a"));
});

test("HTTP: CORS only for allowed origins, 429 over the limit, 400 on bad input", async () => {
  const app = createApp({ llm: async () => ({ content: "hi" }), perHour: 1, log: null });
  const ok = await app.request("/api/help/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:5173", "X-Real-IP": "1.1.1.1" },
    body: JSON.stringify({ messages: [{ role: "user", content: "hello" }] }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");
  const body: any = await ok.json();
  assert.equal(body.reply, "hi");

  const evil = await app.request("/api/help/health", { headers: { Origin: "https://evil.example" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);

  const limited = await app.request("/api/help/chat", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Real-IP": "1.1.1.1" },
    body: JSON.stringify({ messages: [{ role: "user", content: "again" }] }),
  });
  assert.equal(limited.status, 429);

  const bad = await app.request("/api/help/chat", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Real-IP": "2.2.2.2" },
    body: JSON.stringify({ messages: [] }),
  });
  assert.equal(bad.status, 400);
});

test("signed out: status and account never reach the LLM or state a status, in English or Hindi", async () => {
  // Routing is by keyword, so the only LLM call would be the answer itself.
  let called = 0;
  const llm: Llm = async () => { called++; return { content: "Your photo is PENDING." }; };
  const cases: [string, string | undefined, "status" | "account", RegExp][] = [
    ["Why is my photo still waiting?", undefined, "status", /View my submissions/],
    ["मेरी फोटो अभी तक क्यों रुकी है?", undefined, "status", /अपलोड नहीं देख/],
    ["Why is my photo still waiting?", "hi", "status", /अपलोड नहीं देख/],
    ["what is my balance", undefined, "account", /Wallet/],
    ["मेरा बैलेंस कितना है", undefined, "account", /खाता नहीं देख/],
  ];
  for (const [q, lang, helper, inApp] of cases) {
    const out = await chat({ messages: [{ role: "user", content: q }], lang }, llm);
    assert.equal(out.helper, helper, q);
    assert.match(out.reply, inApp, q);
    assert.doesNotMatch(out.reply, /sign in|साइन इन/i, q);
    assert.doesNotMatch(out.reply, /pending|approved|rejected|पेंडिंग|मंज़ूर|रिजेक्ट|लंबित/i, q);
    assert.deepEqual(out.tools_used, []);
  }
  assert.equal(called, 0);
});

test("signed in: status still goes to the LLM with the user's data", async () => {
  mockFetch({ "/participations/my?": { success: true, data: [] } });
  let n = 0;
  const llm: Llm = async () => (++n === 1
    ? { content: null, tool_calls: [{ id: "s", type: "function", function: { name: "my_submissions", arguments: "{}" } }] }
    : { content: "You have no uploads yet." });
  const out = await chat({ messages: [{ role: "user", content: "Why is my photo still waiting?" }], token: "t" }, llm);
  assert.deepEqual(out.tools_used, ["my_submissions"]);
  assert.equal(out.reply, "You have no uploads yet.");
});
