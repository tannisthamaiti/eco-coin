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
 *           without anyone downloading it. Tree drive videos are also covered
 *           through their frames (photos above), which survive re-encoding.
 *   sound   recitations: the Hetzner worker's audio fingerprint (audioprint.py),
 *           32 bits per 50 ms. The same recording re-encoded, compressed or
 *           trimmed lines up with at most about 13% of bits differing; separate
 *           recordings do not line up at all. Kept as JSON, one file each.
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
export type Match = Owner & { kind: "photo" | "video" | "sound"; bits: number };

export const SOUND_MAX_BER = 0.25;      // share of differing bits allowed along the overlap
export const SOUND_MIN_OVERLAP = 200;   // 10 s of 50 ms frames
const SOUND_MIN_VOTES = 5;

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

/** The worker's base64 fingerprint as 32-bit words. */
export function decodeSoundPrint(b64: string): Uint32Array {
  const buf = Buffer.from(b64, "base64");
  const words = new Uint32Array(Math.floor(buf.length / 4));
  for (let i = 0; i < words.length; i++) words[i] = buf.readUInt32LE(i * 4);
  return words;
}

function popcount32(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Lines two sound fingerprints up and returns the share of differing bits at the
 * best offset, or null when no offset gives enough overlap. Candidate offsets come
 * from words that occur exactly in both (votes), as in Haitsma-Kalker.
 */
export function soundMatch(a: Uint32Array, b: Uint32Array): { ber: number; offset: number; overlap: number } | null {
  const where = new Map<number, number[]>();
  b.forEach((v, j) => {
    if (v === 0 || v === 0xffffffff) return;
    const l = where.get(v) ?? [];
    if (l.length < 20) l.push(j);
    where.set(v, l);
  });
  const votes = new Map<number, number>();
  a.forEach((v, i) => { for (const j of where.get(v) ?? []) votes.set(j - i, (votes.get(j - i) ?? 0) + 1); });
  let best: { ber: number; offset: number; overlap: number } | null = null;
  for (const [offset, n] of [...votes].sort((x, y) => y[1] - x[1]).slice(0, 5)) {
    if (n < SOUND_MIN_VOTES) break;
    const i0 = Math.max(0, -offset), i1 = Math.min(a.length, b.length - offset);
    if (i1 - i0 < SOUND_MIN_OVERLAP) continue;
    let diff = 0;
    for (let i = i0; i < i1; i++) diff += popcount32((a[i]! ^ b[i + offset]!) >>> 0);
    const ber = diff / (32 * (i1 - i0));
    if (!best || ber < best.ber) best = { ber, offset, overlap: i1 - i0 };
  }
  return best;
}

/**
 * Files a recitation's sound fingerprint and returns the earlier recitations it
 * matches. Every other stored fingerprint is read, which is fine at trial scale.
 */
export async function recordAndMatchSound(store: VerifierStore, template: string, owner: Owner, b64: string): Promise<Match[]> {
  const mine = decodeSoundPrint(b64);
  const base = `fingerprints/${template}/sound/`;
  const ownTail = `${owner.userId}/${owner.eventId}/${owner.participationId}/${owner.seqNum}.json`;
  const matches: Match[] = [];
  if (mine.length >= SOUND_MIN_OVERLAP) {
    for (const key of await store.list(base)) {
      const tail = key.slice(base.length);
      const [userId, eventId, participationId, file] = tail.split("/");
      if (tail === ownTail || !userId || !eventId || !participationId || !file) continue;
      const theirs = JSON.parse((await store.getText(key)) ?? "null") as { print?: string } | null;
      const m = theirs?.print ? soundMatch(mine, decodeSoundPrint(theirs.print)) : null;
      if (m && m.ber <= SOUND_MAX_BER) {
        matches.push({ kind: "sound", bits: Math.round(m.ber * 32), userId, eventId, participationId, seqNum: parseInt(file, 10) });
      }
    }
  }
  await store.put(`${base}${ownTail}`, JSON.stringify({ print: b64, frames: mine.length }));
  return matches;
}

/**
 * One plain sentence for the verdict, or null when nothing matched. fromVideo: the
 * submission's photos are frames taken from its video.
 */
export function describeMatches(matches: Match[], owner: Owner, fromVideo = false): string | null {
  if (!matches.length) return null;
  const kinds = new Set(matches.map((m) => m.kind));
  const what = kinds.has("video") ? "The same video was" : kinds.has("sound") ? "The same recording (its sound matches) was"
    : fromVideo ? "Frames of this video match a video" : "The same photo was";
  const own = matches.filter((m) => m.userId === owner.userId);
  const others = [...new Set(matches.filter((m) => m.userId !== owner.userId).map((m) => m.userId))];
  const parts: string[] = [];
  if (own.length) {
    const first = own.sort((a, b) => a.seqNum - b.seqNum)[0]!;
    parts.push(`your own submission ${first.seqNum} in ${first.eventId}${own.length > 1 ? ` and ${own.length - 1} more` : ""}`);
  }
  if (others.length) parts.push(`${others.length === 1 ? "another participant's submission" : `submissions from ${others.length} other participants`} (${others.slice(0, 3).join(", ")})`);
  return `${what} already sent in ${parts.join(" and ")}, so a person should check it is new.`.slice(0, 300);
}
