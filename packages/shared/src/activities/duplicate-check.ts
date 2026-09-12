/**
 * Catching a submission that has been sent before.
 *
 * Declared on the ACTIVITY VERSION, not on an event. Every drive built on
 * TREE_PLANTATION 0.1 inherits these checks, including the Ranchi drive --
 * an organiser creating an event does not opt in, and cannot opt out.
 *
 * TWO FRAUDS, TWO CHECKS, AND NEITHER COVERS THE OTHER:
 *
 *   perceptual hash  the same IMAGE sent twice -- re-saved, resized, forwarded
 *                    through WhatsApp. A perceptual hash rather than a checksum,
 *                    because re-encoding a JPEG changes every byte while leaving
 *                    the picture identical to a human.
 *
 *   proximity        the same TREE photographed again -- a genuinely new photo,
 *                    different angle, a month's growth, but the same patch of
 *                    ground. No hash can see this; coordinates can.
 *
 * Either alone has an obvious hole. Worth remembering before someone deletes
 * "the redundant one".
 *
 * NEITHER IS PROOF. Two saplings genuinely planted three metres apart in one
 * yard look exactly like a duplicate, and a household planting several trees is
 * the normal case. These findings belong on the reviewer's screen beside the
 * photo, never on an automatic rejection.
 */

// The thresholds that used to be declared here (5 bits, 25 metres, and 0 metres
// for Green Olympiad) are now parameters of the match.similarity check,
// published per activity in checks/index.ts, with the reasons for each value.

/** The dHash grid. 9 wide so each row yields 8 horizontal comparisons. */
export const HASH_WIDTH = 9;
export const HASH_HEIGHT = 8;
export const HASH_BITS = 64;

/**
 * Hamming distance: how many of the 64 bits differ.
 *
 *   0-5   the same image (resized, recompressed, lightly cropped)
 *   6-10  probably related, worth a human look
 *   >10   different images
 *
 * Postgres does this with bit_count(a # b); this exists for tests and for any
 * comparison outside the database. Returns null rather than a number when
 * either hash is missing or malformed -- "we could not compare" must never
 * render as "compared, and they differ".
 */
export function hashDistance(a: string | null, b: string | null): number | null {
  if (!a || !b || a.length !== HASH_BITS || b.length !== HASH_BITS) return null;
  let d = 0;
  for (let i = 0; i < HASH_BITS; i++) if (a[i] !== b[i]) d++;
  return d;
}
