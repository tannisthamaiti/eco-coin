import sharp from "sharp";
import type { CheckImplementation } from "../check.js";
import { findCandidates, storedEvidenceFor, type Candidate } from "./similar-photos.js";
import { cerebrasConfigured, cerebrasJson, clamp01, type PromptPart } from "../providers/cerebras.js";
import { fetchPhoto } from "../../activity/services/photo-hash.service.js";

type Label = { name: string; scientificName: string | null; score: number };

/** How sure the model must be before a comparison becomes a flag. */
const CONFIDENCE_TO_FLAG = 0.6;

function describeLabels(labels: Label[]): string {
  if (labels.length === 0) return "not identified";
  return labels
    .map((l) => `${l.scientificName ? `${l.name} (${l.scientificName})` : l.name} ${Math.round(l.score * 100)}%`)
    .join(", ");
}

function labelsFrom(data: Record<string, unknown> | undefined): Label[] {
  return Array.isArray(data?.labels) ? (data!.labels as Label[]) : [];
}

async function modelSized(bytes: Buffer | null): Promise<Buffer | null> {
  if (!bytes) return null;
  try {
    return await sharp(bytes).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}

function daysBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const ms = Math.abs(new Date(a).getTime() - new Date(b).getTime());
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
}

type Judgement = { sameSubject: "yes" | "no" | "unclear"; confidence: number; reason: string; model: string };

/**
 * Shows the model both submissions and what is known about them, and asks one
 * question: is this the same individual thing.
 *
 * The model is not told whether the two are from the same claim. That is what
 * the answer is compared against afterwards, and telling it first would tilt
 * the answer towards what is expected.
 */
async function judgePair(args: {
  subject: string;
  mine: { image: Buffer | null; labels: Label[] };
  theirs: { image: Buffer | null; labels: Label[] };
  daysApart: number | null;
  metresApart: number | null;
  hashDistance: number | null;
}): Promise<Judgement> {
  const { subject, mine, theirs } = args;
  const facts = [
    `Subject: ${subject}.`,
    `Time between the two submissions: ${args.daysApart ?? "unknown"} days.`,
    `Distance between where they were taken: ${args.metresApart !== null ? `${Math.round(args.metresApart)} metres` : "unknown"}.`,
    `Perceptual image hash: ${args.hashDistance !== null ? `${args.hashDistance} of 64 bits differ (0 to 5 means a near-identical image)` : "not compared"}.`,
    `A was identified as: ${describeLabels(mine.labels)}.`,
    `B was identified as: ${describeLabels(theirs.labels)}.`,
  ].join("\n");

  const parts: PromptPart[] = [
    {
      type: "text",
      text:
        `${facts}\n\nDo A and B show the same individual ${subject}? ` +
        'Reply only with JSON: {"sameSubject": "yes" | "no" | "unclear", "confidence": <0 to 1>, "reason": "<one plain sentence a reviewer can read>"}',
    },
  ];
  parts.push(mine.image ? { type: "text", text: "Image A, the new submission:" } : { type: "text", text: "Image A: not available." });
  if (mine.image) parts.push({ type: "image", jpeg: mine.image });
  parts.push(theirs.image ? { type: "text", text: "Image B, the earlier submission:" } : { type: "text", text: "Image B: not available." });
  if (theirs.image) parts.push({ type: "image", jpeg: theirs.image });

  const { value, model } = await cerebrasJson<{ sameSubject?: string; confidence?: number; reason?: string }>({
    system:
      `You compare two submissions to an ecological verification programme in India and judge whether both show the same individual ${subject}. ` +
      `The same ${subject} can look different between submissions: another angle, other light, another season, months of change. ` +
      `Two different ones of the same kind can look alike. Use the facts as well as the images. Say unclear when you cannot tell.`,
    user: parts,
  });

  const said = String(value.sameSubject ?? "").trim().toLowerCase();
  const verdict = said === "yes" || said === "no" ? said : "unclear";
  return {
    sameSubject: verdict,
    confidence: clamp01(value.confidence),
    reason: typeof value.reason === "string" ? value.reason.trim() : "",
    model,
  };
}

/** What a comparison means, given what was expected of that pair. */
function concernFor(c: Candidate, j: Judgement | null, subject: string, maxBits: number): string | null {
  // No model needed for this one: a new round must bring a new photo.
  if (c.sameClaim && c.hashDistance !== null && c.hashDistance <= maxBits) {
    return "The same image as an earlier round of this claim, not a new photo.";
  }
  if (!j || j.confidence < CONFIDENCE_TO_FLAG) return null;
  if (c.sameClaim && j.sameSubject === "no") return `May not be the same ${subject} as the earlier round.`;
  if (!c.sameClaim && j.sameSubject === "yes") {
    return c.sameHousehold
      ? `May be the same ${subject} as another claim from this household.`
      : `May be the same ${subject} as another household's claim.`;
  }
  return null;
}

/**
 * Component 3: has this been seen before.
 *
 * Candidates come from the claim's own history, near-identical images and
 * anything submitted nearby. Each pair goes to the Cerebras vision model with
 * both images and what Pl@ntNet (or the model) identified in each. The subject
 * is a parameter, so the same code asks "same tree?" for a plantation and "same
 * dump?" for a garbage report.
 *
 * Without a Cerebras key the candidates are still found and shown to the
 * reviewer, marked as not compared, so a missing key costs the judgement but
 * never hides a lookalike.
 */
export const similarityCheck: CheckImplementation = {
  id: "match.similarity",

  async run(evidence, params, context) {
    const subject = String(params.subject ?? "tree");
    const maxBits = Number(params.maxBits ?? 5);
    const maxMetres = Number(params.maxMetres ?? 25);
    const limit = Number(params.maxCandidates ?? 3);
    const ownRounds = Number(params.ownRounds ?? 2);

    // The image lookup needs the photo's hash, written seconds after the
    // submission. Running before then would store a "nothing similar" that is
    // only true because nothing had been measured yet.
    if (evidence.photoUrl && !evidence.photoRecorded) {
      return {
        outcome: "skipped",
        score: null,
        detail: "The photo is still being processed. This check runs once it is.",
        data: { subject, transient: true },
      };
    }

    const candidates = await findCandidates(evidence, { maxBits, maxMetres, limit, ownRounds });
    if (candidates.length === 0) {
      return {
        outcome: "pass",
        score: null,
        detail: "Nothing earlier to compare with: no earlier rounds, nothing nearby, no similar image.",
        data: { subject, compared: 0 },
      };
    }

    const stored = await storedEvidenceFor(candidates.map((c) => c.roundId));
    const myLabels = labelsFrom(context.resultOf("vision.identify")?.data);
    const myImage = cerebrasConfigured() ? ((await context.images(1).catch(() => []))[0] ?? null) : null;

    // Every pair at once. Each is an independent model call, and one slow
    // answer should not hold up the others.
    const judged = await Promise.all(
      candidates.map(async (c) => {
        const theirs = stored.get(c.roundId);
        const theirImageUrl = c.photoUrl ?? theirs?.frameUrls[0] ?? null;
        let judgement: Judgement | null = null;
        let error: string | null = null;

        if (cerebrasConfigured()) {
          try {
            judgement = await judgePair({
              subject,
              mine: { image: myImage, labels: myLabels },
              theirs: {
                image: theirImageUrl ? await modelSized(await fetchPhoto(theirImageUrl)) : null,
                labels: theirs?.labels ?? [],
              },
              daysApart: daysBetween(evidence.submittedAt, c.submittedAt),
              metresApart: c.metresApart,
              hashDistance: c.hashDistance,
            });
          } catch (err) {
            error = (err as Error).message;
          }
        }

        return {
          model: judgement?.model ?? null,
          comparison: {
            roundId: c.roundId,
            relation: c.sameClaim ? "same-claim" : c.sameHousehold ? "same-household" : "other-household",
            photoUrl: theirImageUrl,
            userName: c.userName,
            accountId: c.accountId,
            submittedAt: c.submittedAt,
            daysApart: daysBetween(evidence.submittedAt, c.submittedAt),
            metresApart: c.metresApart !== null ? Math.round(c.metresApart) : null,
            hashDistance: c.hashDistance,
            verdict: judgement?.sameSubject ?? null,
            confidence: judgement?.confidence ?? null,
            reason: judgement?.reason ?? null,
            concern: concernFor(c, judgement, subject, maxBits),
            error,
          } as Record<string, unknown>,
        };
      }),
    );

    const comparisons = judged.map((j) => j.comparison);
    const model = judged.find((j) => j.model)?.model ?? null;
    const concerns = comparisons.filter((c) => c.concern);
    const answered = comparisons.filter((c) => c.verdict !== null);
    const data = { subject, model, compared: comparisons.length, comparisons };
    const plural = (n: number) => `${n} earlier submission${n === 1 ? "" : "s"}`;

    if (concerns.length > 0) {
      const top = Math.max(...concerns.map((c) => Number(c.confidence ?? 1)));
      return {
        outcome: "fail",
        score: top,
        detail: concerns.length === 1 ? String(concerns[0]!.concern) : `${plural(concerns.length)} need a look.`,
        data,
      };
    }
    if (!cerebrasConfigured()) {
      return {
        outcome: "skipped",
        score: null,
        detail: `${plural(comparisons.length)} found, but the comparison is not switched on yet.`,
        data,
      };
    }
    if (answered.length === 0) {
      return { outcome: "error", score: null, detail: `${plural(comparisons.length)} found, but none could be compared.`, data };
    }
    return {
      outcome: "pass",
      score: null,
      detail: `Compared with ${plural(answered.length)}. Nothing looks wrong.`,
      data,
    };
  },
};
