import sharp from "sharp";
import { db } from "../../../db/index.js";
import { sql } from "drizzle-orm";
import { HASH_WIDTH, HASH_HEIGHT, HASH_BITS } from "@repo/shared";

/**
 * Perceptual hash of a submission photo -- dHash, 64 bits.
 *
 * A checksum answers "are these bytes identical". This answers "do these two
 * pictures look the same", which is the question that matters when someone
 * re-sends a photo they already sent: saving a JPEG again changes every byte,
 * so SHA-256 sees two unrelated files while this sees one picture twice.
 *
 * How it works: shrink the image to 9x8 grey pixels -- discarding colour,
 * resolution and all fine detail, leaving only gross light-and-dark structure
 * -- then compare each pixel with its right-hand neighbour. Brighter is a 1,
 * darker a 0. Eight rows of eight comparisons gives 64 bits. The comparison is
 * relative, which is why the hash survives recompression and brightness
 * changes: turning the whole image up does not change which of two neighbouring
 * pixels is lighter.
 *
 * WHY ON THE SERVER
 * BarterWATER hashed in the browser with a canvas. React Native has no canvas,
 * and doing it here is better anyway: a modified client cannot forge a hash it
 * never computes. The cost is fetching the photo back from Storage once.
 *
 * WHAT IT DOES NOT CATCH: the same tree photographed again next month. That is
 * a genuinely different image and this will correctly say so. Same-tree reuse
 * is caught by comparing coordinates instead -- the two checks cover different
 * halves of the problem and neither is redundant.
 */

/** Rec. 601 luma -- how bright a pixel looks, not its numeric average. */
function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Returns 64 characters of '0' and '1', or null if the image could not be read.
 * Never throws: a photo that cannot be hashed must still be submittable.
 */
export async function hashImage(bytes: Buffer): Promise<string | null> {
  try {
    // `rotate()` with no argument applies the EXIF Orientation tag, so an
    // upright photo and the same photo flagged rotated hash identically.
    // Without it the same picture could produce two hashes and never match
    // itself. `fit: 'fill'` forces the exact grid rather than preserving the
    // aspect ratio, which is what makes hashes comparable across shapes.
    const { data } = await sharp(bytes)
      .rotate()
      .resize(HASH_WIDTH, HASH_HEIGHT, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const grey = new Float64Array(HASH_WIDTH * HASH_HEIGHT);
    for (let i = 0; i < HASH_WIDTH * HASH_HEIGHT; i++) {
      grey[i] = luma(data[i * 3]!, data[i * 3 + 1]!, data[i * 3 + 2]!);
    }

    let bits = "";
    for (let y = 0; y < HASH_HEIGHT; y++) {
      for (let x = 0; x < HASH_WIDTH - 1; x++) {
        bits += grey[y * HASH_WIDTH + x]! > grey[y * HASH_WIDTH + x + 1]! ? "1" : "0";
      }
    }

    // Anything other than 64 means the grid changed, and the bit(64) column
    // would reject the insert -- so fail closed here instead.
    return bits.length === HASH_BITS ? bits : null;
  } catch {
    // A corrupt file, an unsupported format, a decode that would not allocate.
    // None of these should cost the household its submission.
    return null;
  }
}

/**
 * Fetches a photo, with a ceiling so a huge file cannot stall the request.
 * Exported for the verification checks, which fetch photos and saved frames.
 */
export async function fetchPhoto(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      console.warn(`[photo-hash] fetch ${res.status} for ${url}`);
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > 15 * 1024 * 1024) {
      console.warn("[photo-hash] photo larger than 15MB, skipping");
      return null;
    }
    return buf;
  } catch (err) {
    console.warn("[photo-hash] fetch failed:", (err as Error).message);
    return null;
  }
}

export type RoundPhotoRef = {
  roundId: string;
  submissionId: string;
  participationId: string;
  eventId: string;
  userId: string;
  accountId: string;
  photoUrl: string;
  latitude: number | null;
  longitude: number | null;
};

/**
 * Records a round's photo for duplicate checking.
 *
 * DELIBERATELY NEVER THROWS. This runs after the submission has already been
 * stored. A failure here costs the duplicate check for one photo; letting it
 * propagate would cost the household its submission, which is a far worse
 * trade. Failures are logged, and a row with a null hash is still written so
 * the proximity check works and so it is visible that hashing was attempted
 * and did not succeed -- as opposed to never having run.
 */
export async function recordSubmissionPhoto(ref: RoundPhotoRef): Promise<void> {
  try {
    const bytes = await fetchPhoto(ref.photoUrl);
    const hash = bytes ? await hashImage(bytes) : null;

    await db.execute(sql`
      insert into public.submission_photos
        (round_id, submission_id, participation_id, event_id, user_id,
         account_id, photo_url, photo_hash, latitude, longitude)
      values (${ref.roundId}, ${ref.submissionId}, ${ref.participationId},
              ${ref.eventId}, ${ref.userId}, ${ref.accountId}, ${ref.photoUrl},
              ${hash}::bit(64), ${ref.latitude}, ${ref.longitude})
      on conflict (round_id) do update
        set photo_hash = excluded.photo_hash,
            latitude   = excluded.latitude,
            longitude  = excluded.longitude
    `);

    console.log(
      `[photo-hash] round ${ref.roundId}: ${hash ? "hashed" : "NOT hashed"}` +
        `${ref.latitude !== null ? ", geo recorded" : ", no geo"}`,
    );
  } catch (err) {
    console.error("[photo-hash] could not record photo:", (err as Error).message);
  }
}
