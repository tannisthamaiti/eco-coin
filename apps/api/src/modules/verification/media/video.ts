import { spawn } from "child_process";
import { mkdtemp, writeFile, readFile, rm } from "fs/promises";
import { createRequire } from "module";
import { tmpdir } from "os";
import path from "path";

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
const FFMPEG = (require("@ffmpeg-installer/ffmpeg") as { path: string }).path;
const FFPROBE = (require("@ffprobe-installer/ffprobe") as { path: string }).path;

/** Matches the storage bucket's ceiling, with a little room. */
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

/** Frames are written to the photo bucket, which already accepts JPEGs. */
const FRAME_BUCKET = "submissions";

function run(bin: string, args: string[], timeoutMs: number): Promise<string> {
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
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`the video could not be fetched (${res.status})`);
  if (Number(res.headers.get("content-length")) > MAX_VIDEO_BYTES) {
    throw new Error("the video is larger than 60 MB");
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.byteLength > MAX_VIDEO_BYTES) throw new Error("the video is larger than 60 MB");

  const dir = await mkdtemp(path.join(tmpdir(), "round-video-"));
  try {
    const input = path.join(dir, "input");
    await writeFile(input, bytes);

    const info = JSON.parse(
      await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", input], 20_000),
    ) as {
      format?: { duration?: string };
      streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[];
    };

    const stream = info.streams?.find((s) => s.codec_type === "video");
    if (!stream) {
      return { hasVideo: false, durationSeconds: null, width: null, height: null, frames: [], frameTimes: [] };
    }

    const measured = Number(info.format?.duration ?? stream.duration);
    const durationSeconds = Number.isFinite(measured) && measured > 0 ? measured : null;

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
      width: stream.width ?? null,
      height: stream.height ?? null,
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
