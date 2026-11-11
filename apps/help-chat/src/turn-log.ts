import fs from "node:fs";
import path from "node:path";
import type { Outcome } from "./chat";
import type { Helper } from "./router";

/**
 * One line per question, kept privately on the server for the admin report.
 * No IP address, no sign-in token, no earlier turns: only the question, how
 * it was routed and a trimmed copy of the answer.
 */
export type Turn = {
  at: string; // ISO time (UTC)
  q: string; // the question, at most 500 characters
  helper: Helper;
  tools: string[];
  lang: string; // "en", "hi", "bn" as asked, else "hi" if written in Devanagari, else "en"
  outcome: Outcome;
  reply: string; // at most 600 characters
};

export interface TurnLog {
  add(t: Turn): void;
  /** Turns with from <= at < to (ISO strings), oldest first. */
  read(fromIso: string, toIso: string): Turn[];
}

export const Q_MAX = 500;
export const REPLY_MAX = 600;

export function langOf(asked: string | undefined, question: string): string {
  if (asked && ["en", "hi", "bn"].includes(asked)) return asked;
  return /[ऀ-ॿ]/.test(question) ? "hi" : "en";
}

/**
 * JSONL files, one per month (turns-2026-11.jsonl), in a folder only this
 * user can read. Months older than keepMonths are deleted when a new month's
 * file is started. Writing never throws: a full disk must not stop the chat.
 */
export function fileLog(dir: string, keepMonths = 12): TurnLog {
  const fileFor = (month: string) => path.join(dir, `turns-${month}.jsonl`);
  let current = "";
  const prune = () => {
    const oldest = new Date();
    oldest.setUTCDate(1);
    oldest.setUTCMonth(oldest.getUTCMonth() - (keepMonths - 1));
    const keepFrom = oldest.toISOString().slice(0, 7);
    for (const f of fs.readdirSync(dir)) {
      const m = /^turns-(\d{4}-\d{2})\.jsonl$/.exec(f);
      if (m && m[1]! < keepFrom) fs.rmSync(path.join(dir, f), { force: true });
    }
  };
  return {
    add(t) {
      try {
        const month = t.at.slice(0, 7);
        if (month !== current) {
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          current = month;
          prune();
        }
        fs.appendFileSync(fileFor(month), JSON.stringify(t) + "\n", { mode: 0o600 });
      } catch (e) {
        console.error("help-chat: could not write the turn log:", (e as Error).message);
      }
    },
    read(fromIso, toIso) {
      const out: Turn[] = [];
      let files: string[] = [];
      try { files = fs.readdirSync(dir).filter((f) => /^turns-\d{4}-\d{2}\.jsonl$/.test(f)).sort(); } catch { return out; }
      const [fromM, toM] = [fromIso.slice(0, 7), toIso.slice(0, 7)];
      for (const f of files) {
        const month = f.slice(6, 13);
        if (month < fromM || month > toM) continue;
        for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
          if (!line) continue;
          try {
            const t = JSON.parse(line) as Turn;
            if (t.at >= fromIso && t.at < toIso) out.push(t);
          } catch { /* a torn last line after a crash */ }
        }
      }
      return out.sort((a, b) => a.at.localeCompare(b.at));
    },
  };
}

/** For tests. */
export function memoryLog(): TurnLog & { turns: Turn[] } {
  const turns: Turn[] = [];
  return {
    turns,
    add: (t) => { turns.push(t); },
    read: (from, to) => turns.filter((t) => t.at >= from && t.at < to),
  };
}
