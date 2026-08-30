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

export type DuplicateCheckPolicy = {
  /**
   * Hamming distance at or below which two photos count as the same image.
   *
   * Deliberately tighter than the textbook 10. Measured on BarterWATER's real
   * submissions: the same photo recompressed, resized or brightened lands at
   * 0-2 differing bits, while two genuinely different photos sharing a
   * background -- same sky, same ground, a different sapling in front -- land
   * at only 7. A cutoff of 10 would therefore flag two trees in one yard as a
   * duplicate. 5 sits above every same-image case measured and well below 7.
   *
   * Raising this trades a false accusation against an honest household for a
   * slightly better chance of catching a heavily edited reuse. Do not raise it
   * without re-measuring on real photos.
   */
  maxHashBits: number;

  /**
   * Metres within which two submissions are treated as the same spot.
   *
   * A consumer phone's GPS is good to roughly 5-15 m in the open and much worse
   * under tree cover, which is precisely where these photos get taken. 25 m is
   * wide enough that the same tree twice reliably matches, and narrow enough to
   * separate neighbouring plots.
   */
  maxMetres: number;
};

/** Keyed by `${typeIdentifier}_${version}`, exactly like the verifier maps. */
const duplicatePolicies: Record<string, DuplicateCheckPolicy> = {
  TREE_PLANTATION_0_1: { maxHashBits: 5, maxMetres: 25 },

  // Green Olympiad: hash yes, proximity no.
  //
  // The fraud here is one confirmation screenshot forwarded around a classroom,
  // which is exactly what a perceptual hash catches -- and a screenshot re-saved
  // by a messaging app is a near-identical image, so the same tight cutoff
  // applies.
  //
  // maxMetres is 0 because a website registration has no location: submissions
  // carry no coordinates, and a proximity rule over a whole school would flag
  // every honest classmate. Zero disables the geographic half rather than
  // leaving a number that quietly means "anywhere".
  GREEN_OLYMPIAD_0_1: { maxHashBits: 5, maxMetres: 0 },
};

/**
 * The duplicate-check policy for an activity version, or null when that
 * version does not ask for one.
 *
 * Null means "this activity does not check", which is not the same as "checked
 * and found nothing" -- callers must keep those apart when they report to a
 * reviewer.
 */
export function getDuplicatePolicy(
  typeIdentifier: string,
  version: string,
): DuplicateCheckPolicy | null {
  const key = `${typeIdentifier}_${version.replace(/\./g, '_')}`;
  return duplicatePolicies[key] ?? null;
}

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
