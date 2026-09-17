import { spawn } from "child_process";
import { createWriteStream } from "fs";
import { mkdtemp, readFile, rm } from "fs/promises";
import { createRequire } from "module";
import { tmpdir } from "os";
import path from "path";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { putVideoObject, r2Video } from "../../upload/video-storage.js";

/**
 * Measuring a submitted video and pulling still frames out of it.
 *
 * Shared by every check that needs to look inside a video: the 30-second check
 * reads the duration, and the identification and similarity checks read the
 * frames, so a video is downloaded and decoded once per run, not once per check.
 *
 * The ffmpeg and ffprobe binaries come from npm packages rather than the
 * system, because the server has no ffmpeg and installing one needs root. The
 * package picks the linux-x64 build at install time.
 */
const require = createRequire(import.meta.url);
export const FFMPEG = (require("@ffmpeg-installer/ffmpeg") as { path: string }).path;
export const FFPROBE = (require("@ffprobe-installer/ffprobe") as { path: string }).path;

/**
 * Matches the video bucket's ceiling. A video chosen from the phone's gallery
 * can be long and large before it is cut to 30 seconds, so this is far above
 * what a recording made in the app comes to.
 */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

/** Frames are written to the photo bucket, which already accepts JPEGs. */
const FRAME_BUCKET = "submissions";

export function run(bin: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(bin)} took longer than ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`${path.basename(bin)} exited ${code}: ${stderr.slice(-300)}`));
    });
  });
}

/**
 * Streams a video to disk, stopping at MAX_VIDEO_BYTES.
 *
 * Streamed rather than read into memory: a 200 MB gallery video held as one
 * Buffer would sit in the same small server that runs the rest of the API.
 */
export async function downloadVideo(url: string, dest: string): Promise<number> {
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body) throw new Error(`the video could not be fetched (${res.status})`);
  if (Number(res.headers.get("content-length")) > MAX_VIDEO_BYTES) {
    throw new Error("the video is larger than 200 MB");
  }

  let bytes = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      if (bytes > MAX_VIDEO_BYTES) done(new Error("the video is larger than 200 MB"));
      else done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body as any), limit, createWriteStream(dest));
  return bytes;
}

export type VideoProbe = {
  hasVideo: boolean;
  durationSeconds: number | null;
  /** As shown: width and height swapped for a video filmed upright. */
  width: number | null;
  height: number | null;
  bitsPerSecond: number | null;
};

/** Reads length, picture size and bitrate from the file, never from the client. */
export async function probeVideo(file: string): Promise<VideoProbe> {
  const info = JSON.parse(
    await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], 20_000),
  ) as {
    format?: { duration?: string; bit_rate?: string };
    streams?: {
      codec_type?: string;
      width?: number;
      height?: number;
      duration?: string;
      tags?: { rotate?: string };
      side_data_list?: { rotation?: number }[];
    }[];
  };

  const stream = info.streams?.find((s) => s.codec_type === "video");
  if (!stream) return { hasVideo: false, durationSeconds: null, width: null, height: null, bitsPerSecond: null };

  const measured = Number(info.format?.duration ?? stream.duration);
  const rotation = Math.abs(Number(stream.tags?.rotate ?? stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0));
  const sideways = rotation === 90 || rotation === 270;
  const bits = Number(info.format?.bit_rate);

  return {
    hasVideo: true,
    durationSeconds: Number.isFinite(measured) && measured > 0 ? measured : null,
    width: (sideways ? stream.height : stream.width) ?? null,
    height: (sideways ? stream.width : stream.height) ?? null,
    bitsPerSecond: Number.isFinite(bits) && bits > 0 ? bits : null,
  };
}

export type VideoAnalysis = {
  /** False when the file decodes but carries no video stream at all. */
  hasVideo: boolean;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  /** JPEG stills, evenly spaced through the clip. */
  frames: Buffer[];
  /** Where in the clip each frame was taken, in seconds. */
  frameTimes: number[];
};

/**
 * Downloads a video, measures it and extracts `frameCount` evenly spaced frames.
 *
 * Frames are taken from the middle of equal slices rather than at the very
 * start and end, where a clip is most often the ground, a thumb or a blur.
 * ffmpeg applies the phone's rotation flag while decoding, so a video filmed
 * upright gives upright frames.
 */
export async function analyseVideo(url: string, frameCount: number): Promise<VideoAnalysis> {
  const dir = await mkdtemp(path.join(tmpdir(), "round-video-"));
  try {
    const input = path.join(dir, "input");
    await downloadVideo(url, input);

    const probe = await probeVideo(input);
    if (!probe.hasVideo) {
      return { hasVideo: false, durationSeconds: null, width: null, height: null, frames: [], frameTimes: [] };
    }
    const { durationSeconds } = probe;

    const frames: Buffer[] = [];
    const frameTimes: number[] = [];
    if (durationSeconds !== null) {
      for (let i = 0; i < frameCount; i++) {
        const at = Number((((i + 0.5) * durationSeconds) / frameCount).toFixed(2));
        const output = path.join(dir, `frame-${i}.jpg`);
        await run(
          FFMPEG,
          ["-v", "error", "-ss", String(at), "-i", input, "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "4", "-y", output],
          20_000,
        );
        frames.push(await readFile(output));
        frameTimes.push(at);
      }
    }

    return {
      hasVideo: true,
      durationSeconds,
      width: probe.width,
      height: probe.height,
      frames,
      frameTimes,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Saves frames next to the photos so the reviewer can see them without playing
 * the video, and so later checks on other rounds can compare against them
 * without decoding the video again. Returns the public URLs that were written.
 */
export async function storeFrames(roundId: string, frames: Buffer[]): Promise<string[]> {
  // Frames live beside their video: on Cloudflare R2 when it is set up.
  if (r2Video()) {
    const stored: string[] = [];
    for (const [i, frame] of frames.entries()) {
      try {
        const url = await putVideoObject(`frames/${roundId}/${i}.jpg`, new Uint8Array(frame), "image/jpeg");
        if (url) stored.push(url);
      } catch (err) {
        console.warn(`[video] could not store frame ${i} for round ${roundId} on R2:`, (err as Error).message);
      }
    }
    return stored;
  }

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return [];

  const urls: string[] = [];
  for (const [i, frame] of frames.entries()) {
    const objectPath = `frames/${roundId}/${i}.jpg`;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${FRAME_BUCKET}/${objectPath}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        "content-type": "image/jpeg",
        "x-upsert": "true",
      },
      body: new Uint8Array(frame),
    });
    if (!res.ok) {
      console.warn(`[video] could not store frame ${i} for round ${roundId}: ${res.status}`);
      continue;
    }
    urls.push(`${SUPABASE_URL}/storage/v1/object/public/${FRAME_BUCKET}/${objectPath}`);
  }
  return urls;
}
