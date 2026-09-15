import type { CheckImplementation } from "../check.js";
import { fetchPhoto } from "../../activity/services/photo-hash.service.js";
import { photoDateFromFile } from "../media/photo-date.js";

/**
 * Component 5: was the photo taken recently.
 *
 * Waste disposal accepts a photo chosen from the phone's gallery and pays
 * automatically when every check passes. Without this, an old photo, or one
 * downloaded from the internet, could be paid as long as nobody had sent it
 * here before. A gallery photo must carry a date within the allowed hours of
 * the round being sent; one that is older, or has no date at all, fails, and
 * a failure sends the round to an officer. Nothing here rejects anyone.
 *
 * WHERE THE DATE COMES FROM. The photo file itself first, because that is what
 * was stored. The app's compression can strip the date from the file, so the
 * app also reads it from the original on the phone and sends it with the
 * round; that is used when the file has none.
 *
 * A photo taken with the app's camera passes when it carries no date, since it
 * was taken moments before sending. When it does carry one, the date is
 * checked the same way, so a gallery photo labelled as a camera photo by a
 * modified app is still caught if its file says it is old.
 *
 * Nothing here is about waste. Any activity whose photos should be recent can
 * run it.
 */
function describeAge(hours: number): string {
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(hours * 60));
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  if (hours < 48) {
    const whole = Math.round(hours);
    return `${whole} hour${whole === 1 ? "" : "s"}`;
  }
  return `${Math.round(hours / 24)} days`;
}

/** Phone clocks drift, and a guessed time zone can be an hour or two out. */
const FUTURE_TOLERANCE_HOURS = 2;

export const photoDateCheck: CheckImplementation = {
  id: "media.photoDate",

  async run(evidence, params) {
    const maxAgeHours = Number(params.maxAgeHours ?? 24);
    const assumedOffset = String(params.timezone ?? "+00:00");

    if (!evidence.photoUrl) {
      return { outcome: "skipped", score: null, detail: "No photo came with this round." };
    }

    const fromGallery = evidence.photoSource === "uploaded";
    const bytes = await fetchPhoto(evidence.photoUrl);
    if (!bytes) {
      return {
        outcome: "error",
        score: null,
        detail: "The photo could not be fetched, so when it was taken is not known.",
        data: { source: fromGallery ? "gallery" : "camera", maxAgeHours },
      };
    }

    const inFile = await photoDateFromFile(bytes, assumedOffset);
    const fromPhone =
      evidence.photoTakenAt && !Number.isNaN(Date.parse(evidence.photoTakenAt)) ? new Date(evidence.photoTakenAt) : null;
    const takenAt = inFile ?? fromPhone;

    const data: Record<string, unknown> = {
      source: fromGallery ? "gallery" : "camera",
      maxAgeHours,
      takenAt: takenAt?.toISOString() ?? null,
      dateFrom: inFile ? "photo file" : fromPhone ? "phone" : null,
    };

    if (!takenAt) {
      if (!fromGallery) {
        return { outcome: "pass", score: null, detail: "Taken with the app's camera while sending.", data };
      }
      return {
        outcome: "fail",
        score: null,
        detail:
          "Chosen from the phone, and the photo has no date in it. Screenshots and downloaded or forwarded images usually have none.",
        data,
      };
    }

    const submitted = evidence.submittedAt ? new Date(evidence.submittedAt) : new Date();
    const ageHours = (submitted.getTime() - takenAt.getTime()) / 3_600_000;
    data.ageHours = Math.round(ageHours * 10) / 10;
    const where = fromGallery ? "Chosen from the phone and taken" : "Taken";

    if (ageHours < -FUTURE_TOLERANCE_HOURS) {
      return {
        outcome: "fail",
        score: null,
        detail: "The photo's date is later than when the round was sent, so the date is wrong or was changed.",
        data,
      };
    }
    if (ageHours > maxAgeHours) {
      return {
        outcome: "fail",
        score: null,
        detail: `${where} ${describeAge(ageHours)} before it was sent. A photo must be taken within ${maxAgeHours} hours.`,
        data,
      };
    }
    return {
      outcome: "pass",
      score: null,
      detail: ageHours <= 0 ? `${where} just before it was sent.` : `${where} ${describeAge(ageHours)} before it was sent.`,
      data,
    };
  },
};
