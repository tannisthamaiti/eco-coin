import fs from "node:fs";
import path from "node:path";
import { config } from "../config";

export type HelpPage = { name: string; title: string; keywords: string[]; text: string };

let cache: HelpPage[] | null = null;

/** Help pages are apps/help-chat/help/*.md: `# Title`, then `keywords: a, b`. */
export function loadHelpPages(dir = config.helpDir): HelpPage[] {
  if (cache && dir === config.helpDir) return cache;
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")); } catch { files = []; }
  const pages = files.map((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8").replace(/\r/g, "");
    const title = text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? f;
    const kw = text.match(/^keywords:\s*(.+)$/m)?.[1] ?? "";
    return {
      name: f.replace(/\.md$/, ""),
      title,
      keywords: kw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
      text,
    };
  });
  if (dir === config.helpDir) cache = pages;
  return pages;
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const STOP = new Set("a an the i my me to do how is are can what why where when of in on for it and or with".split(" "));

/** Ranks pages by keyword and title hits, then plain word overlap. */
export function searchHelp(query: string, pages = loadHelpPages()): HelpPage[] {
  const q = query.toLowerCase();
  const qWords = words(q).filter((w) => !STOP.has(w));
  const scored = pages.map((p) => {
    let score = 0;
    for (const k of p.keywords) if (k && q.includes(k)) score += 3;
    const titleWords = new Set(words(p.title));
    const body = new Set(words(p.text));
    for (const w of qWords) {
      if (titleWords.has(w)) score += 2;
      else if (body.has(w)) score += 0.5;
    }
    return { p, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.p);
}
