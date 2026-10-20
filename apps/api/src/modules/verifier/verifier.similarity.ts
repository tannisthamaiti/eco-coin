import jpeg from "jpeg-js";
import { sha256 } from "./verifier.catalog.js";
import type { VerifierStore } from "./verifier.store.js";

/**
 * "Seen before?" for the mini-app verifier, the same idea as the main app's
 * match.similarity check, on R2 instead of Postgres.
 *
 *   photos  a 64-bit perceptual hash (dHash). The same picture re-saved, resized
 *           or forwarded lands within a few bits; two different photos sharing a
 *           background at about 7 or more. Same threshold as the main app: 5.
 *   videos  the stored file's size and R2 ETag. The upload always uses the same
 *           part size, so the same file sent again gets the same fingerprint
 *           without anyone downloading it. A re-encoded copy is not caught.
 *
 * Every fingerprint is filed as an empty marker whose NAME says everything:
 *
 *   fingerprints/<template>/<kind>/<fingerprint>/<userId>/<eventId>/<participationId>/<seq>
 *
 * so finding matches is one listing, with no reads. A match is compared across
 * every user and event of the template, and with the participation's own earlier
 * rounds: each round must bring a new photo or video.
 *
 * A match is never proof (two saplings in one yard look alike), so it never
 * fails anyone: it only turns a PASS into UNCERTAIN for a person to look at.
 */

export const PHOTO_MAX_BITS = 5;
const W = 9;
const H = 8;

export type Owner = { userId: string; eventId: string; participationId: string; seqNum: number };
export type Match = Owner & { kind: "photo" | "video"; bits: number };

/** dHash of a JPEG as 16 hex characters, or null when it cannot be decoded. Never throws. */
export function photoHash(bytes: Buffer): string | null {
  try {
    const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 256 });
    const { width, height, data } = img;
    if (width < W || height < H) return null;
    // Box-average the picture down to a 9x8 grey grid (Rec. 601 luma).
    const grey = new Float64Array(W * H);
    for (let gy = 0; gy < H; gy++) {
      const y0 = Math.floor((gy * height) / H), y1 = Math.floor(((gy + 1) * height) / H);
      for (let gx = 0; gx < W; gx++) {
        const x0 = Math.floor((gx * width) / W), x1 = Math.floor(((gx + 1) * width) / W);
        let sum = 0, n = 0;
        // Every other pixel is plenty for an average and halves the work.
        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const i = (y * width + x) * 4;
            sum += 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
            n++;
          }
        }
        grey[gy * W + gx] = n ? sum / n : 0;
      }
    }
    let hex = "";
    for (let y = 0; y < H; y++) {
      let byte = 0;
      for (let x = 0; x < W - 1; x++) byte = (byte << 1) | (grey[y * W + x]! > grey[y * W + x + 1]! ? 1 : 0);
      hex += byte.toString(16).padStart(2, "0");
    }
    return hex;
  } catch {
    return null;
  }
}

function bitsApart(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < a.length; i += 2) {
    let x = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** A video's fingerprint from its stored size and ETag (see above). */
export const videoPrint = (bytes: number, etag: string) => sha256(`${bytes}:${etag.replace(/"/g, "")}`).slice(0, 32);

/**
 * Files this submission's fingerprints and returns the earlier submissions that
 * share one. Safe to run again for the same submission (a retried check).
 */
export async function recordAndMatch(store: VerifierStore, template: string, owner: Owner,
  prints: { kind: "photo" | "video"; print: string }[]): Promise<Match[]> {
  const ownTail = `/${owner.userId}/${owner.eventId}/${owner.participationId}/${owner.seqNum}`;
  const matches = new Map<string, Match>();
  for (const kind of ["photo", "video"] as const) {
    const mine = prints.filter((p) => p.kind === kind).map((p) => p.print);
    if (!mine.length) continue;
    const base = `fingerprints/${template}/${kind}/`;
    for (const key of await store.list(base)) {
      const [print, userId, eventId, participationId, seq] = key.slice(base.length).split("/");
      if (!print || !userId || !eventId || !participationId || !seq) continue;
      if (`/${userId}/${eventId}/${participationId}/${seq}` === ownTail) continue;
      const bits = Math.min(...mine.map((m) => (kind === "photo" ? (m.length === print.length ? bitsApart(m, print) : 99) : m === print ? 0 : 99)));
      if (bits > (kind === "photo" ? PHOTO_MAX_BITS : 0)) continue;
      const id = `${kind}/${userId}/${eventId}/${participationId}/${seq}`;
      const prev = matches.get(id);
      if (!prev || bits < prev.bits) matches.set(id, { kind, bits, userId, eventId, participationId, seqNum: Number(seq) });
    }
    for (const print of new Set(mine)) await store.put(`${base}${print}${ownTail}`, "", "text/plain");
  }
  return [...matches.values()];
}

/** One plain sentence for the verdict, or null when nothing matched. */
export function describeMatches(matches: Match[], owner: Owner): string | null {
  if (!matches.length) return null;
  const what = matches.some((m) => m.kind === "video") ? "video" : "photo";
  const own = matches.filter((m) => m.userId === owner.userId);
  const others = [...new Set(matches.filter((m) => m.userId !== owner.userId).map((m) => m.userId))];
  const parts: string[] = [];
  if (own.length) {
    const first = own.sort((a, b) => a.seqNum - b.seqNum)[0]!;
    parts.push(`your own submission ${first.seqNum} in ${first.eventId}${own.length > 1 ? ` and ${own.length - 1} more` : ""}`);
  }
  if (others.length) parts.push(`${others.length === 1 ? "another participant's submission" : `submissions from ${others.length} other participants`} (${others.slice(0, 3).join(", ")})`);
  return `The same ${what} was already sent in ${parts.join(" and ")}, so a person should check it is new.`.slice(0, 300);
}
