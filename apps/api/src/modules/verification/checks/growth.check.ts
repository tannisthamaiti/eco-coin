import sharp from "sharp";
import type { CheckImplementation, CheckResult } from "../check.js";
import { storedEvidenceFor } from "./similar-photos.js";
import { cerebrasConfigured, cerebrasJson, clamp01, type PromptPart } from "../providers/cerebras.js";
import { fetchPhoto } from "../../activity/services/photo-hash.service.js";

/** How sure the model must be before its judgement becomes a flag or a pass. */
const CONFIDENCE = 0.6;

type Growth = "bigger" | "same" | "smaller" | "unclear";

async function modelSized(bytes: Buffer | null): Promise<Buffer | null> {
  if (!bytes) return null;
  try {
    return await sharp(bytes).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}

function pickEvenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  return Array.from({ length: max }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / max)]!);
}

function daysBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const ms = Math.abs(new Date(b).getTime() - new Date(a).getTime());
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
}

/**
 * Component 4: has it grown since the last approved round.
 *
 * WITHOUT A RULER IN THE FRAME, SIZE IS JUDGED, NOT MEASURED. Two phone videos
 * are shot from different distances, angles and zoom, so how big the plant
 * looks in the picture says nothing on its own. The model is told to size it
 * against things that do not grow, a wall, a fence, a pot, a door, and to say
 * unclear when those are not visible in both rounds. The result is bigger,
 * about the same, or smaller, never centimetres.
 *
 * The baseline is the last APPROVED round of the same claim. A pending or
 * refused round is not something anyone has vouched for.
 *
 * The earlier round's frames are attached as a comparison, which the officer's
 * checks card already shows with its reason, so no app change is needed to see
 * what was compared.
 */
export const growthCheck: CheckImplementation = {
  id: "match.growth",

  async run(evidence, params, context): Promise<CheckResult> {
    const subject = String(params.subject ?? "tree");
    const perRound = Math.max(1, Math.min(3, Number(params.framesPerRound ?? 2)));
    const flagNoGrowthAfterDays = Number(params.flagNoGrowthAfterDays ?? 90);

    const baseline = [...evidence.earlierRounds].reverse().find((r) => r.status === "APPROVED");
    if (!baseline) {
      return {
        outcome: "skipped",
        score: null,
        detail: "No earlier approved round of this claim, so there is nothing to compare growth with yet.",
        data: { subject },
      };
    }
    if (!cerebrasConfigured()) {
      return { outcome: "skipped", score: null, detail: "The growth comparison is not switched on yet.", data: { subject } };
    }

    // Frames the video check saved for the earlier round, or its photo if it
    // came from before tree rounds became video.
    const saved = (await storedEvidenceFor([baseline.roundId])).get(baseline.roundId)?.frameUrls ?? [];
    const baselineUrls = pickEvenly(saved.length > 0 ? saved : baseline.photoUrl ? [baseline.photoUrl] : [], perRound);
    if (baselineUrls.length === 0) {
      return {
        outcome: "skipped",
        score: null,
        detail: "The earlier round has no saved frames or photo to compare with.",
        data: { subject, baselineRoundId: baseline.roundId },
      };
    }

    const before = (await Promise.all(baselineUrls.map(async (url) => modelSized(await fetchPhoto(url))))).filter(
      (b): b is Buffer => b !== null,
    );
    const now = await context.images(perRound);
    if (before.length === 0 || now.length === 0) {
      return {
        outcome: "skipped",
        score: null,
        detail: "Could not load images from both rounds, so growth was not compared.",
        data: { subject, baselineRoundId: baseline.roundId },
      };
    }

    const days = daysBetween(baseline.submittedAt, evidence.submittedAt);

    const parts: PromptPart[] = [
      {
        type: "text",
        text:
          `Set A was taken ${days ?? "an unknown number of"} days before set B. Both show what should be the same ${subject}.\n` +
          `Compare the size of the ${subject} in B with A. ` +
          'Reply only with JSON: {"growth": "bigger" | "same" | "smaller" | "unclear", "confidence": <0 to 1>, ' +
          '"reason": "<one plain sentence a reviewer can read>", "sizeCues": "<the fixed objects you used to judge size, or none>"}',
      },
      { type: "text", text: `Set A, the earlier round (${before.length} frame${before.length === 1 ? "" : "s"}):` },
      ...before.map((jpeg) => ({ type: "image" as const, jpeg })),
      { type: "text", text: `Set B, this round (${now.length} frame${now.length === 1 ? "" : "s"}):` },
      ...now.map((jpeg) => ({ type: "image" as const, jpeg })),
    ];

    const { value, model } = await cerebrasJson<{
      growth?: string;
      confidence?: number;
      reason?: string;
      sizeCues?: string;
    }>({
      system:
        `You compare a young ${subject} in two sets of photos taken some days apart, for a tree planting programme in India. ` +
        "The photos are frames from phone videos, so distance, angle and zoom differ between them. " +
        `Judge the ${subject}'s size only against things that do not grow, such as a wall, fence, pot, door, bricks or a person, ` +
        "never by how large it looks in the picture. Leaves drop and come back with the seasons. " +
        "Say unclear when no fixed object is visible in both sets, or the views differ too much to tell.",
      user: parts,
    });

    const said = String(value.growth ?? "").trim().toLowerCase();
    const growth: Growth = said === "bigger" || said === "same" || said === "smaller" ? said : "unclear";
    const confidence = clamp01(value.confidence);
    const reason = typeof value.reason === "string" ? value.reason.trim() : "";
    const sizeCues = typeof value.sizeCues === "string" ? value.sizeCues.trim() : "";
    const since = days === null ? "the last approved round" : `${days} day${days === 1 ? "" : "s"} ago`;

    let concern: string | null = null;
    let outcome: CheckResult["outcome"];
    let detail: string;

    if (growth === "smaller" && confidence >= CONFIDENCE) {
      concern = `Looks smaller than ${since}. It may be damaged, cut back, or a different plant.`;
      outcome = "fail";
      detail = concern;
    } else if (growth === "same" && confidence >= CONFIDENCE && days !== null && days >= flagNoGrowthAfterDays) {
      concern = `No visible growth in ${days} days.`;
      outcome = "fail";
      detail = concern;
    } else if (growth === "bigger" && confidence >= CONFIDENCE) {
      outcome = "pass";
      detail = `Looks bigger than ${since}.`;
    } else if (growth === "same" && confidence >= CONFIDENCE) {
      outcome = "pass";
      detail = `About the same size as ${since}, which is expected after so short a time.`;
    } else {
      outcome = "skipped";
      detail = "Could not judge growth from these videos, for example no fixed object visible in both.";
    }

    return {
      outcome,
      score: growth === "unclear" ? null : confidence,
      detail,
      data: {
        subject,
        model,
        growth,
        confidence,
        sizeCues,
        days,
        baselineRoundId: baseline.roundId,
        baselineFrames: baselineUrls,
        // Shaped like a similarity comparison so the officer's checks card
        // shows the earlier round's frame and the model's reason without change.
        comparisons: [
          {
            roundId: baseline.roundId,
            relation: "same-claim",
            photoUrl: baselineUrls[0],
            daysApart: days,
            metresApart: null,
            hashDistance: null,
            reason: [reason, sizeCues ? `Judged against: ${sizeCues}.` : ""].filter(Boolean).join(" "),
            concern,
          },
        ],
      },
    };
  },
};
