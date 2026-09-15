import { cerebrasJson, clamp01 } from "./cerebras.js";
import type { Identification } from "./plantnet.js";

/**
 * What to look for, per subject. Adding a subject such as garbage is a line
 * here and an entry in the published policy, not a new check.
 */
const LOOK_FOR: Record<string, string> = {
  tree:
    "a tree, sapling or planted seedling. If one is present, name its most likely species first, preferring species common in India.",
  garbage:
    "dumped garbage, litter or waste. If present, name the kinds of waste visible, such as plastic bags, bottles, construction debris, food waste or electronic waste.",
  // Disposal, not dumping: the photo is proof that waste went somewhere proper.
  // Waste lying on the ground is exactly what this must NOT count as present.
  "waste disposal":
    "waste being disposed of properly: rubbish placed in a dustbin, a bin bag, a recycling bin or a waste collection point, or a spot that has just been cleaned up. Waste left lying on open ground does not count. If present, name the kind of waste and where it is being put.",
};

export function describesSubject(subject: string): boolean {
  return subject in LOOK_FOR;
}

/**
 * Identifies a subject with the Cerebras vision model.
 *
 * Used for anything Pl@ntNet does not cover, and for trees when Pl@ntNet is not
 * set up. The finding records which provider answered, so a reviewer and an
 * auditor can tell a botanical identification from a general model's opinion.
 */
export async function identifyWithVision(images: Buffer[], subject: string): Promise<Identification> {
  const lookFor = LOOK_FOR[subject] ?? `${subject}.`;

  const { value, model } = await cerebrasJson<{
    present?: boolean;
    labels?: { name?: string; scientificName?: string | null; score?: number }[];
  }>({
    system:
      "You check photos submitted to an ecological verification programme in India. " +
      "Describe only what is visible in the images. Do not guess beyond them.",
    user: [
      {
        type: "text",
        // "labels" always describes what is visible, even when the subject is
        // absent. Measured on the first live run: asked only for a tree, the
        // model saw a hanging fern, answered present=false with no labels, and
        // the reviewer was told nothing about what the photo actually showed.
        // scientificName asked for separately. Measured on a live claim: the
        // model named "potato plant (Solanum tuberosum)" inside the name for one
        // round and only "leafy nightshade bush" for the next, so the species
        // was there or not by chance. A field of its own is asked for every time.
        text:
          `The images are from one submission. Decide whether they show ${lookFor} ` +
          'Reply only with JSON: {"present": true or false, "labels": [{"name": "<what you see>", "scientificName": "<Latin name or null>", "score": <confidence from 0 to 1>}]}. ' +
          '"present" is only about that question. "labels" always names the main things actually visible, ' +
          "at most three, best first, even when present is false, so a reviewer can see what the photo shows instead. " +
          "For any plant or tree, name the most likely species in plain words and give its Latin name in scientificName, " +
          "as precisely as the images allow, even when it is not the subject asked about. Use null for things that are not living plants, " +
          "or when the species cannot be told.",
      },
      ...images.slice(0, 3).map((jpeg) => ({ type: "image" as const, jpeg })),
    ],
  });

  const labels = (value.labels ?? [])
    .filter((l): l is { name: string; scientificName?: string | null; score?: number } => typeof l?.name === "string" && l.name.trim() !== "")
    .slice(0, 3)
    .map((l) => ({
      name: l.name.trim(),
      scientificName: typeof l.scientificName === "string" && l.scientificName.trim() && l.scientificName.trim().toLowerCase() !== "null"
        ? l.scientificName.trim()
        : null,
      score: clamp01(l.score),
    }));

  return {
    provider: "cerebras",
    providerVersion: model,
    recognised: value.present === true,
    labels,
  };
}
