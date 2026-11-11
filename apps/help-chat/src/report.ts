import { cerebras, type Llm } from "./llm";
import type { Turn, TurnLog } from "./turn-log";

/**
 * The admin report: counts over a date range, plus a short written summary in
 * English and Hindi. Dates are Indian calendar days (IST, UTC+5:30), both ends
 * included.
 */
export type Report = {
  from: string;
  to: string;
  total: number;
  per_day: { day: string; questions: number }[];
  per_helper: Record<string, number>;
  per_language: Record<string, number>;
  per_outcome: Record<string, number>;
  top_questions: { question: string; count: number; helper: string }[];
  not_answered: { at: string; question: string; helper: string; outcome: string }[];
  summary: { en: string; hi: string } | null;
  summary_error?: string;
};

const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_DAYS = 92;

export const dayOf = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);

/** {from, to} as IST dates -> the UTC instants that bound them; an Error with a person-readable message if not valid. */
export function rangeOf(from: unknown, to: unknown): { fromIso: string; toIso: string; days: string[] } {
  if (typeof from !== "string" || typeof to !== "string" || !DATE.test(from) || !DATE.test(to)) {
    throw new Error("Send from and to as dates, like 2026-11-04.");
  }
  const start = Date.parse(`${from}T00:00:00Z`) - IST_MS;
  const end = Date.parse(`${to}T00:00:00Z`) - IST_MS + DAY_MS;
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("Send from and to as dates, like 2026-11-04.");
  if (end <= start) throw new Error("The start date must be on or before the end date.");
  const n = (end - start) / DAY_MS;
  if (n > MAX_DAYS) throw new Error(`Choose at most ${MAX_DAYS} days.`);
  const days = Array.from({ length: n }, (_, i) => new Date(start + IST_MS + i * DAY_MS).toISOString().slice(0, 10));
  return { fromIso: new Date(start).toISOString(), toIso: new Date(end).toISOString(), days };
}

/** Same question despite case, punctuation and spacing. Keeps Devanagari. */
export const normalise = (q: string) =>
  q.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

export function stats(turns: Turn[], days: string[]): Omit<Report, "from" | "to" | "summary" | "summary_error"> {
  const byDay = count(turns.map((t) => dayOf(t.at)));
  const groups = new Map<string, { question: string; count: number; helper: string }>();
  for (const t of turns) {
    const k = normalise(t.q);
    if (!k) continue;
    const g = groups.get(k) ?? { question: t.q.trim(), count: 0, helper: t.helper };
    g.count += 1;
    groups.set(k, g);
  }
  return {
    total: turns.length,
    per_day: days.map((day) => ({ day, questions: byDay[day] ?? 0 })),
    per_helper: count(turns.map((t) => t.helper)),
    per_language: count(turns.map((t) => t.lang)),
    per_outcome: count(turns.map((t) => t.outcome)),
    top_questions: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 10),
    not_answered: turns
      .filter((t) => t.outcome === "fallback" || t.outcome === "no_answer")
      .slice(-20).reverse()
      .map((t) => ({ at: t.at, question: t.q, helper: t.helper, outcome: t.outcome })),
  };
}

const SUMMARY = `You write a short report for the Eco-coin team about what people asked the app's Help chat.
Eco-coin: households plant trees and take part in events (Green Olympiad, waste disposal, Paani Baawni recitation), upload photos and videos as proof, and earn tree tokens and Rainbow Currency.
Helpers: guide = how to use the app; rewards = what you can earn; account = their own wallet (the chat can only point them to the app); status = their own uploads (same); general = anything else.
Outcomes: answered; in_app = pointed to the app for their own account or uploads; no_answer or fallback = the chat could not answer.

Write two versions of the same report: English, and Hindi in Devanagari with simple everyday words.
Each version: 120 to 220 words. One short paragraph on the overall picture, then 3 to 5 bullet points ("- ") on the main themes and what confused people, what the chat could not answer, and one or two concrete suggestions (a help page to add or improve, or something to change in the app).
Use only the numbers given; do not invent figures. Do not quote anyone's personal details.
Answer with JSON only: {"en": "...", "hi": "..."}`;

export async function summarise(s: ReturnType<typeof stats>, turns: Turn[], from: string, to: string, llm: Llm): Promise<{ en: string; hi: string }> {
  const sample = turns.slice(-120).map((t) => `${t.helper}/${t.outcome}/${t.lang}: ${t.q.slice(0, 200)}`).join("\n");
  const figures = { from, to, total: s.total, per_helper: s.per_helper, per_language: s.per_language, per_outcome: s.per_outcome, top_questions: s.top_questions };
  const r = await llm({
    messages: [
      { role: "system", content: SUMMARY },
      { role: "user", content: `Figures:\n${JSON.stringify(figures)}\n\nQuestions (helper/outcome/language: text), latest last:\n${sample}` },
    ],
    maxTokens: 3000,
  });
  const text = r.content ?? "";
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const parsed = JSON.parse(json) as { en?: unknown; hi?: unknown };
  if (typeof parsed.en !== "string" || typeof parsed.hi !== "string" || !parsed.en.trim() || !parsed.hi.trim()) {
    throw new Error("The summary came back incomplete.");
  }
  return { en: parsed.en.trim(), hi: parsed.hi.trim() };
}

const EMPTY = {
  en: "Nobody asked the Help chat anything in this period.",
  hi: "इस अवधि में Help chat से किसी ने कोई सवाल नहीं पूछा।",
};

export async function buildReport(log: TurnLog, from: unknown, to: unknown, llm: Llm = cerebras): Promise<Report> {
  const { fromIso, toIso, days } = rangeOf(from, to);
  const turns = log.read(fromIso, toIso);
  const s = stats(turns, days);
  const base = { from: from as string, to: to as string, ...s };
  if (!turns.length) return { ...base, summary: EMPTY };
  try {
    return { ...base, summary: await summarise(s, turns, base.from, base.to, llm) };
  } catch {
    return { ...base, summary: null, summary_error: "The written summary could not be made just now. The figures above are complete; try again in a few minutes for the summary." };
  }
}
