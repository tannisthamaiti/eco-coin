import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { sql } from "drizzle-orm";
import { db } from "../../../db/index.js";
import type { RoundEvidence } from "../check.js";
import { FFMPEG, downloadVideo, probeVideo, run } from "./video.js";
import { putVideoObject } from "../../upload/video-storage.js";

/**
 * Cuts a round's video to its first 30 seconds and re-encodes it small, before
 * any check looks at it.
 *
 * WHY. A household may now choose a video from the phone's gallery instead of
 * recording in the app, and a gallery video is often longer than 30 seconds and
 * filmed at full quality. Keeping the first 30 seconds means the 30-second
 * check measures what is kept. Re-encoding at 1 Mbps also shrinks recordings
 * from older app versions, which the phone left at about 4.6 Mbps: the first
 * real tree video was 16.8 MB, where this gives about 4 MB.
 *
 * WHAT IS KEPT. The cut video replaces the round's videoUrl, so every check and
 * the reviewer see the same file. The original stays in storage and its URL is
 * kept on the round as originalVideoUrl, so nothing the household sent is lost.
 *
 * Decided by measuring the file, never by what the app says about it.
 */
const BUCKET = "submission-videos";

/** What the in-app recorder is capped at. */
const TARGET_BITRATE = "1000k";

/** A file already at or near the cap is left alone rather than encoded twice. */
const REENCODE_ABOVE_BPS = 1_500_000;

/** The recorder films 640 x 480; the short side of anything larger is brought down to 480. */
const SHORT_SIDE = 480;

/**
 * One encode at a time. The API shares a two-core server with other services,
 * and a burst of gallery uploads must queue rather than take every core.
 */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

export type PreparedVideo = {
  url: string;
  originalUrl: string;
  originalSeconds: number;
  originalBytes: number;
  bytes: number;
  /** True when the original ran longer than the allowed length and was cut. */
  trimmed: boolean;
};

async function uploadPrepared(file: string, key: string): Promise<string> {
  // Cloudflare R2 when it is set up, beside the uploaded videos; Supabase otherwise.
  const onR2 = await putVideoObject(`prepared/${key}.mp4`, new Uint8Array(await readFile(file)), "video/mp4");
  if (onR2) return onR2;

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("storage is not configured on the server");

  const objectPath = `prepared/${key}.mp4`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      "content-type": "video/mp4",
      "x-upsert": "true",
    },
    body: new Uint8Array(await readFile(file)),
  });
  if (!res.ok) throw new Error(`the cut video could not be stored (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

/**
 * Returns the prepared video, or null when the original is already short and
 * small enough to use as it is.
 */
export function prepareVideo(url: string, key: string, seconds: number, toleranceSeconds: number): Promise<PreparedVideo | null> {
  // Already a prepared copy, on Supabase or on R2.
  if (url.includes(`/${BUCKET}/prepared/`) || /\/prepared\/[^/]+\.mp4$/.test(url)) return Promise.resolve(null);

  return oneAtATime(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "prepare-video-"));
    try {
      const input = path.join(dir, "input");
      const originalBytes = await downloadVideo(url, input);
      const probe = await probeVideo(input);
      if (!probe.hasVideo || probe.durationSeconds === null) return null;

      const trimmed = probe.durationSeconds > seconds + toleranceSeconds;
      const heavy = probe.bitsPerSecond !== null && probe.bitsPerSecond > REENCODE_ABOVE_BPS;
      if (!trimmed && !heavy) return null;

      // Scale by the short side, never up. -2 keeps the other side even, which
      // H.264 needs. The size is worked out here from the measured picture, so
      // the filter needs no expressions to escape.
      const landscape = (probe.width ?? 0) >= (probe.height ?? 0);
      const scale = landscape
        ? `scale=-2:${Math.min(SHORT_SIDE, probe.height ?? SHORT_SIDE)}`
        : `scale=${Math.min(SHORT_SIDE, probe.width ?? SHORT_SIDE)}:-2`;

      const output = path.join(dir, "prepared.mp4");
      await run(
        FFMPEG,
        [
          "-v", "error",
          "-i", input,
          "-t", String(seconds),
          "-map", "0:v:0", "-an",
          "-vf", scale,
          "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
          "-b:v", TARGET_BITRATE, "-maxrate", "1200k", "-bufsize", "2000k",
          "-threads", "1",
          "-movflags", "+faststart",
          "-y", output,
        ],
        300_000,
      );

      const after = await probeVideo(output);
      if (!after.hasVideo || after.durationSeconds === null) throw new Error("the cut video could not be read back");

      const prepared = await uploadPrepared(output, key);
      return {
        url: prepared,
        originalUrl: url,
        originalSeconds: Math.round(probe.durationSeconds * 10) / 10,
        originalBytes,
        bytes: (await readFile(output)).byteLength,
        trimmed,
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

/**
 * Prepares a round's video and points the round at the result. Never throws:
 * if preparing fails, the checks run on the original and report what they find.
 */
export async function prepareRoundVideo(evidence: RoundEvidence, seconds: number, toleranceSeconds: number): Promise<void> {
  if (!evidence.videoUrl) return;
  try {
    const prepared = await prepareVideo(evidence.videoUrl, evidence.roundId, seconds, toleranceSeconds);
    if (!prepared) return;

    const patch = {
      videoUrl: prepared.url,
      originalVideoUrl: prepared.originalUrl,
      videoPrepared: {
        trimmed: prepared.trimmed,
        originalSeconds: prepared.originalSeconds,
        originalBytes: prepared.originalBytes,
        bytes: prepared.bytes,
      },
    };

    // The round lives inside a jsonb array. One statement rewrites just this
    // round's data, so a review saved to another round at the same moment is
    // not overwritten.
    await db.execute(sql`
      update public.event_submissions s
         set history = (
           select jsonb_agg(
                    case when e.r->>'id' = ${evidence.roundId}
                         then jsonb_set(e.r, '{data}', coalesce(e.r->'data', '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb)
                         else e.r end
                    order by e.ord)
             from jsonb_array_elements(s.history) with ordinality as e(r, ord))
       where s.id = ${evidence.submissionId}::uuid
    `);

    evidence.videoUrl = prepared.url;
    console.log(
      `[video] round ${evidence.roundId}: ${prepared.originalSeconds}s, ${(prepared.originalBytes / 1e6).toFixed(1)} MB` +
        ` -> ${seconds}s max, ${(prepared.bytes / 1e6).toFixed(1)} MB${prepared.trimmed ? " (cut)" : ""}`,
    );
  } catch (err) {
    console.warn(`[video] could not prepare the video for round ${evidence.roundId}:`, (err as Error).message);
  }
}
