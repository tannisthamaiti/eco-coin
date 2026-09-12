import type { CheckImplementation } from "../check.js";
import { identifyPlant, plantnetConfigured } from "../providers/plantnet.js";
import { cerebrasConfigured } from "../providers/cerebras.js";
import { identifyWithVision } from "../providers/vision-identify.js";

const PLANT_SUBJECTS = new Set(["tree", "plant"]);

/**
 * Component 2: what is in the picture.
 *
 * The subject comes from the policy. Trees and plants go to Pl@ntNet, the
 * botanical service. Anything else, garbage for example, goes to the Cerebras
 * vision model, and so do trees while Pl@ntNet has no key. Which provider
 * answered is part of the detail the reviewer reads, because a botanical
 * identification and a general model's opinion deserve different trust.
 *
 * Works on the photo, or on frames from the video when there is no photo.
 */
export const identifyCheck: CheckImplementation = {
  id: "vision.identify",

  async run(evidence, params, context) {
    const subject = String(params.subject ?? "tree");
    const minScore = Number(params.minScore ?? 0);
    const usePlantnet = PLANT_SUBJECTS.has(subject) && plantnetConfigured();

    if (!usePlantnet && !cerebrasConfigured()) {
      return {
        outcome: "skipped",
        score: null,
        detail: "No identification service is switched on yet.",
        data: { subject, reason: "neither PLANTNET_API_KEY nor CEREBRAS_API_KEY is set" },
      };
    }

    const images = await context.images(3);
    if (images.length === 0) {
      return { outcome: "skipped", score: null, detail: "No photo or video frames to look at.", data: { subject } };
    }

    const identification = usePlantnet
      ? await identifyPlant(images)
      : await identifyWithVision(images, subject);

    const source = identification.provider === "plantnet" ? "Pl@ntNet" : "Cerebras vision";
    const noun = PLANT_SUBJECTS.has(subject) ? "tree or plant" : subject;
    const top = identification.labels[0];
    const data = { subject, minScore, imagesLooked: images.length, ...identification };

    if (!identification.recognised) {
      return { outcome: "fail", score: 0, detail: `${source}: no ${noun} was recognised.`, data };
    }

    if (!top) {
      return { outcome: "pass", score: null, detail: `${source}: a ${noun} is there, but it could not be named.`, data };
    }

    const name = top.scientificName && top.scientificName !== top.name ? `${top.name} (${top.scientificName})` : top.name;
    const percent = Math.round(top.score * 100);

    if (top.score < minScore) {
      return {
        outcome: "fail",
        score: top.score,
        detail: `${source}: something may be there, but nothing matched well. Best guess ${name}, ${percent}%.`,
        data,
      };
    }
    return { outcome: "pass", score: top.score, detail: `${source}: ${name}, ${percent}% match.`, data };
  },
};
