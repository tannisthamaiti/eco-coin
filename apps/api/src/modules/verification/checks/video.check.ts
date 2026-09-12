import type { CheckImplementation } from "../check.js";
import { storeFrames } from "../media/video.js";

/**
 * Component 1: is it a real 30-second video.
 *
 * Measured on the server from the file itself. The app stops recording at 30
 * seconds, but a modified app or a clip picked from elsewhere would not, so
 * nothing about the length is taken from the client.
 *
 * Conclusive: a 12-second video is not 30 seconds, and no judgement is needed
 * to say so. Nothing here is about trees; a garbage report runs it unchanged.
 */
export const videoCheck: CheckImplementation = {
  id: "media.video",

  async run(evidence, params, context) {
    const seconds = Number(params.seconds ?? 30);
    const tolerance = Number(params.toleranceSeconds ?? 2);

    if (!evidence.videoUrl) {
      return { outcome: "skipped", score: null, detail: "No video came with this round." };
    }

    const video = await context.video();
    if (!video || !video.hasVideo) {
      return { outcome: "fail", score: null, detail: "The file has no video in it.", data: { seconds } };
    }
    if (video.durationSeconds === null) {
      return {
        outcome: "error",
        score: null,
        detail: "The video could not be measured, so its length is not known.",
        data: { seconds },
      };
    }

    const frameUrls = await storeFrames(evidence.roundId, video.frames);
    const measured = Math.round(video.durationSeconds * 10) / 10;
    const size = video.width && video.height ? `, ${video.width} x ${video.height}` : "";
    const data = {
      seconds,
      toleranceSeconds: tolerance,
      durationSeconds: measured,
      width: video.width,
      height: video.height,
      frameUrls,
      frameTimes: video.frameTimes,
    };

    if (Math.abs(video.durationSeconds - seconds) <= tolerance) {
      return { outcome: "pass", score: null, detail: `Runs ${measured} seconds${size}.`, data };
    }
    return {
      outcome: "fail",
      score: null,
      detail: `Runs ${measured} seconds, but ${seconds} were asked for.`,
      data,
    };
  },
};
