import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { chat } from "../src/chat";
import type { Llm } from "../src/llm";
import { buildReport, dayOf, normalise, rangeOf } from "../src/report";
import { createApp } from "../src/server";
import { fileLog, memoryLog, type Turn } from "../src/turn-log";

const SECRET = "s".repeat(32);
const turn = (at: string, q: string, over: Partial<Turn> = {}): Turn =>
  ({ at, q, helper: "guide", tools: [], lang: "en", outcome: "answered", reply: "ok", ...over });

test("dates are Indian days: 19:00 UTC is the next day in IST; ranges include both ends", () => {
  assert.equal(dayOf("2026-11-03T19:00:00.000Z"), "2026-11-04");
  const r = rangeOf("2026-11-04", "2026-11-05");
  assert.equal(r.fromIso, "2026-11-03T18:30:00.000Z");
  assert.equal(r.toIso, "2026-11-05T18:30:00.000Z");
  assert.deepEqual(r.days, ["2026-11-04", "2026-11-05"]);
  assert.throws(() => rangeOf("2026-11-05", "2026-11-04"), /on or before/);
  assert.throws(() => rangeOf("4 Nov", "2026-11-04"), /like 2026-11-04/);
  assert.throws(() => rangeOf("2026-01-01", "2026-11-04"), /at most 92 days/);
});

test("the same question in different case or punctuation is counted together, Hindi included", () => {
  assert.equal(normalise("How do I upload?!"), normalise("how do i  upload"));
  assert.equal(normalise("मेरा बैलेंस कितना है?"), "मेरा बैलेंस कितना है");
});

test("chat turns are logged without IP, token or earlier turns; the chat answer is unchanged", async () => {
  const log = memoryLog();
  const app = createApp({ llm: async () => ({ content: "Use the Activity tab." }), log, perHour: 100 });
  const res = await app.request("/api/help/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Real-IP": "9.9.9.9", Authorization: "Bearer secret-token" },
    body: JSON.stringify({ messages: [{ role: "user", content: "hello there" }, { role: "assistant", content: "earlier" }, { role: "user", content: "How do I upload my tree video?" }] }),
  });
  const body: any = await res.json();
  assert.equal(body.reply, "Use the Activity tab.");
  assert.equal(body.outcome, undefined);
  assert.equal(log.turns.length, 1);
  const t = log.turns[0]!;
  assert.equal(t.q, "How do I upload my tree video?");
  assert.equal(t.helper, "guide");
  assert.equal(t.outcome, "answered");
  assert.equal(t.lang, "en");
  assert.doesNotMatch(JSON.stringify(t), /9\.9\.9\.9|secret-token|earlier|hello there/);
});

test("signed-out balance in Hindi is logged as in_app, hi, account", async () => {
  const log = memoryLog();
  const app = createApp({ llm: async () => ({ content: "x" }), log, perHour: 100 });
  await app.request("/api/help/chat", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Real-IP": "1.2.3.4" },
    body: JSON.stringify({ messages: [{ role: "user", content: "मेरा बैलेंस कितना है" }] }),
  });
  assert.equal(log.turns[0]!.outcome, "in_app");
  assert.equal(log.turns[0]!.lang, "hi");
  assert.equal(log.turns[0]!.helper, "account");
});

test("report: counts per day, helper, language and outcome; top questions; not answered; summary in both languages", async () => {
  const log = memoryLog();
  log.turns.push(
    turn("2026-11-04T05:00:00.000Z", "How do I upload?"),
    turn("2026-11-04T06:00:00.000Z", "how do I upload"),
    turn("2026-11-05T06:00:00.000Z", "मेरा बैलेंस", { helper: "account", lang: "hi", outcome: "in_app" }),
    turn("2026-11-05T07:00:00.000Z", "What is a stanza score?", { helper: "general", outcome: "fallback" }),
    turn("2026-11-10T07:00:00.000Z", "outside the range"),
  );
  let asked = "";
  const llm: Llm = async (req) => {
    asked = String(req.messages[1]!.content);
    return { content: 'Here: {"en": "People mostly asked how to upload.", "hi": "लोगों ने ज़्यादातर अपलोड के बारे में पूछा।"}' };
  };
  const r = await buildReport(log, "2026-11-04", "2026-11-06", llm);
  assert.equal(r.total, 4);
  assert.deepEqual(r.per_day, [{ day: "2026-11-04", questions: 2 }, { day: "2026-11-05", questions: 2 }, { day: "2026-11-06", questions: 0 }]);
  assert.deepEqual(r.per_helper, { guide: 2, account: 1, general: 1 });
  assert.deepEqual(r.per_language, { en: 3, hi: 1 });
  assert.deepEqual(r.per_outcome, { answered: 2, in_app: 1, fallback: 1 });
  assert.deepEqual(r.top_questions[0], { question: "How do I upload?", count: 2, helper: "guide" });
  assert.deepEqual(r.not_answered.map((x) => x.question), ["What is a stanza score?"]);
  assert.equal(r.summary?.en, "People mostly asked how to upload.");
  assert.match(r.summary!.hi, /अपलोड/);
  assert.doesNotMatch(asked, /outside the range/);
});

test("report: no questions means no LLM call; a broken summary still returns the figures", async () => {
  let calls = 0;
  const empty = await buildReport(memoryLog(), "2026-11-04", "2026-11-04", async () => { calls++; return { content: "{}" }; });
  assert.equal(empty.total, 0);
  assert.match(empty.summary!.hi, /सवाल/);
  assert.equal(calls, 0);

  const log = memoryLog();
  log.turns.push(turn("2026-11-04T05:00:00.000Z", "hello"));
  const broken = await buildReport(log, "2026-11-04", "2026-11-04", async () => ({ content: "not json" }));
  assert.equal(broken.total, 1);
  assert.equal(broken.summary, null);
  assert.match(broken.summary_error!, /figures above are complete/);
});

test("HTTP report: needs the secret; 503 when not set up; 400 on bad dates", async () => {
  const log = memoryLog();
  const app = createApp({ llm: async () => ({ content: '{"en":"e","hi":"h"}' }), log, reportSecret: SECRET });
  const call = (headers: Record<string, string>, body: unknown) =>
    app.request("/api/help/report", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

  assert.equal((await call({}, { from: "2026-11-04", to: "2026-11-04" })).status, 401);
  assert.equal((await call({ "X-Report-Secret": "wrong" }, { from: "2026-11-04", to: "2026-11-04" })).status, 401);
  assert.equal((await call({ "X-Report-Secret": SECRET }, { from: "yesterday", to: "2026-11-04" })).status, 400);
  const ok = await call({ "X-Report-Secret": SECRET }, { from: "2026-11-04", to: "2026-11-04" });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as any).total, 0);

  const off = createApp({ log, reportSecret: "" });
  assert.equal((await off.request("/api/help/report", { method: "POST", body: "{}" })).status, 503);
  const short = createApp({ log, reportSecret: "too-short" });
  assert.equal((await short.request("/api/help/report", { method: "POST", headers: { "X-Report-Secret": "too-short" }, body: "{}" })).status, 401);
});

test("asking the chat for a report points to the admin panel, in the picker's language, without the LLM", async () => {
  let calls = 0;
  const llm: Llm = async () => { calls++; return { content: "x" }; };
  const cases: [string, string | undefined, RegExp][] = [
    ["generate a report", undefined, /Help chat report.*Generate report/s],
    ["Can you make the help chat report?", "en", /Admins/],
    ["रिपोर्ट बनाओ", undefined, /एडमिन.*Help chat report/s],
    ["generate a report", "hi", /रिपोर्ट नहीं बना सकता/],
    ["रिपोर्ट चाहिए", "en", /can't make reports/],
  ];
  for (const [q, lang, want] of cases) {
    const out = await chat({ messages: [{ role: "user", content: q }], lang }, llm);
    assert.match(out.reply, want, q);
    assert.equal(out.helper, "general", q);
  }
  assert.equal(calls, 0);
  // Reporting a problem is not a request for the report.
  const other = await chat({ messages: [{ role: "user", content: "I want to report a fake upload" }] }, async () => { calls++; return { content: "Tell the organiser." }; });
  assert.equal(other.reply, "Tell the organiser.");
});

test("the picker's language wins over earlier turns: fixed replies and the LLM's last instruction", async () => {
  const hindiHistory = [
    { role: "user" as const, content: "पेड़ कैसे लगाएँ?" },
    { role: "assistant" as const, content: "गड्ढा खोदें।" },
  ];
  const fixed = await chat({ messages: [...hindiHistory, { role: "user", content: "मेरा बैलेंस कितना है" }], lang: "en" }, async () => ({ content: "x" }));
  assert.match(fixed.reply, /^I can't see your account/);

  let last = "";
  const llm: Llm = async (req) => { last = String(req.messages[req.messages.length - 1]!.content); return { content: "Open the Activity tab." }; };
  await chat({ messages: [...hindiHistory, { role: "user", content: "how do I upload a video?" }], lang: "en" }, llm);
  assert.match(last, /in English only, even if earlier messages were in another language/);
  await chat({ messages: [{ role: "user", content: "how do I upload a video?" }], lang: "hi" }, llm);
  assert.match(last, /in Hindi only/);
  await chat({ messages: [{ role: "user", content: "how do I upload a video?" }] }, llm);
  assert.equal(last, "how do I upload a video?"); // Auto: no extra instruction
});

test("file log: one private file per month, read by range, old months pruned, torn lines skipped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "help-log-"));
  try {
    fs.writeFileSync(path.join(dir, "turns-2020-01.jsonl"), "{}\n");
    const log = fileLog(dir, 12);
    const now = new Date().toISOString();
    log.add(turn(now, "first"));
    log.add(turn(now, "second"));
    fs.appendFileSync(path.join(dir, `turns-${now.slice(0, 7)}.jsonl`), '{"at":"broken');
    assert.ok(!fs.existsSync(path.join(dir, "turns-2020-01.jsonl")));
    const got = log.read(new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 60_000).toISOString());
    assert.deepEqual(got.map((t) => t.q), ["first", "second"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
