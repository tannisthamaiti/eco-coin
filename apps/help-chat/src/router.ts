import type { Llm } from "./llm";

export const HELPERS = ["guide", "rewards", "account", "status", "general"] as const;
export type Helper = (typeof HELPERS)[number];

/**
 * Phrases that point at one helper, with a weight. Phrases beat single words
 * so "how many coins can I get" (rewards) and "how many coins do I have"
 * (account) land in different places.
 */
const RULES: Record<Exclude<Helper, "general">, [RegExp, number][]> = {
  guide: [
    [/\bhow (do|can|should) i\b|\bhow to\b|\bwhere (do|can|is)\b|\bsteps?\b/, 2],
    [/\b(upload|photo|picture|video|record|camera|sign ?up|register|otp|log ?in|password|profile|join|recitation|paani|baawni|stanza|vote|voting)\b/, 1],
    [/कैसे|अपलोड|फोटो|वीडियो|लॉगिन|पासवर्ड/, 2],
  ],
  rewards: [
    [/\b(can|will|would) i (get|earn)\b|\bhow (much|many) .*(get|earn)\b|\bearn(ing)?\b|\brewards?\b|\bwhat do i get\b/, 3],
    [/\b(benefit|benefits|electricity|units|rainbow|milk|worth|pay|paid)\b/, 1],
    [/कितना मिलेगा|कमा|इनाम|फायदा|बिजली/, 3],
  ],
  account: [
    [/\b(my|mera|meri) (balance|wallet|coins|tokens|trees|transactions?|money)\b|\bhow (many|much) .*\b(do i have|have i got|i have)\b/, 3],
    [/\b(balance|transactions?|wallet|history)\b/, 1],
    [/बैलेंस|मेरे पेड़|मेरे सिक्के/, 3],
  ],
  status: [
    [/\b(still )?(waiting|pending|stuck)\b|\bnot (yet )?(approved|checked|credited)\b|\bwhy (is|was|has) my\b|\b(rejected|declined)\b/, 3],
    [/\b(status|approved|checked|check|review|verified|verification)\b/, 1],
    [/रुक|अभी तक|रिजेक्ट|स्थिति|मंजूर नहीं|पेंडिंग/, 3],
  ],
};

/** Which helper a screen of the app suggests, when the words alone do not decide. */
const SCREEN_HINTS: [RegExp, Helper][] = [
  [/wallet/i, "account"],
  [/benefit/i, "rewards"],
  [/participation|submission|round|activity/i, "status"],
  [/event|vote|profile|signup|login|verify|recitation/i, "guide"],
];

export function scoreHelpers(text: string): Record<Helper, number> {
  const t = text.toLowerCase();
  const scores = { guide: 0, rewards: 0, account: 0, status: 0, general: 0 } as Record<Helper, number>;
  for (const [helper, rules] of Object.entries(RULES) as [Helper, [RegExp, number][]][]) {
    for (const [re, w] of rules) if (re.test(t)) scores[helper] += w;
  }
  return scores;
}

export type RouteDecision = { helper: Helper; by: "keywords" | "screen" | "llm" | "default" };

/** Keyword and screen rules; null when they do not decide. */
export function routeByRules(text: string, screen?: string): RouteDecision | null {
  const ranked = Object.entries(scoreHelpers(text)).sort((a, b) => b[1] - a[1]) as [Helper, number][];
  const [first, second] = ranked;
  if (first && first[1] > 0 && first[1] > (second?.[1] ?? 0)) return { helper: first[0], by: "keywords" };
  if (screen) {
    // A tie between helpers is settled by the screen only when the screen's
    // helper is one of the tied ones, or nothing matched at all.
    const hint = SCREEN_HINTS.find(([re]) => re.test(screen))?.[1];
    const tied = ranked.filter(([, s]) => s === first?.[1]).map(([h]) => h);
    if (hint && (first?.[1] === 0 || tied.includes(hint))) return { helper: hint, by: "screen" };
  }
  return null;
}

const CLASSIFY = `Sort a question from a user of the Eco-coin app (households plant trees, take part in events, upload photos/videos, earn tokens and Rainbow Currency) into ONE helper:
guide = how to use the app (sign up, profile, events, uploading, recitation, voting)
rewards = what you can earn in general (coins, tokens, benefits)
account = this person's own balance, transactions or trees
status = this person's own uploads and why they are waiting, approved or rejected
general = anything else (greetings, about the project)
Answer with the single word only.`;

export async function route(text: string, screen: string | undefined, llm: Llm): Promise<RouteDecision> {
  const ruled = routeByRules(text, screen);
  if (ruled) return ruled;
  try {
    const r = await llm({
      messages: [{ role: "system", content: CLASSIFY }, { role: "user", content: text.slice(0, 500) }],
      maxTokens: 300,
    });
    const word = (r.content ?? "").toLowerCase().match(/guide|rewards|account|status|general/)?.[0] as Helper | undefined;
    if (word) return { helper: word, by: "llm" };
  } catch {
    // Fall through: a classifier outage should not stop the answer.
  }
  return { helper: "general", by: "default" };
}
