import type { FindingOutcome } from "@repo/shared";
import type { VideoAnalysis } from "./media/video.js";

/** One round as submitted: what a household sent at one moment. */
export type RoundRef = {
  roundId: string;
  submittedAt: string | null;
  status: string | null;
  photoUrl: string | null;
  videoUrl: string | null;
  latitude: number | null;
  longitude: number | null;
};

/**
 * Everything a check may look at for one round. Loaded once and handed to every
 * check in the policy, so adding a check never adds a query per check.
 */
export type RoundEvidence = RoundRef & {
  /** The claim this round belongs to: one tree, one garbage report. */
  submissionId: string;
  participationId: string;
  accountId: string;
  eventId: string;
  typeIdentifier: string;
  version: string;
  /** True once the photo has been fetched and a row written for it. */
  photoRecorded: boolean;
  /** True when that row carries a perceptual hash. */
  hashed: boolean;
  /** How the app says the photo was made: "camera", or "uploaded" from the gallery. */
  photoSource: string | null;
  /** When the phone says a gallery photo was taken, read from the original before upload. */
  photoTakenAt: string | null;
  /** Rounds of the same claim submitted before this one, oldest first. */
  earlierRounds: RoundRef[];
};

export type CheckResult = {
  outcome: FindingOutcome;
  score: number | null;
  detail: string;
  data?: Record<string, unknown>;
};

/**
 * Shared by every check in one run.
 *
 * The expensive things, downloading and decoding a video, fetching a photo,
 * happen at most once per run however many checks ask for them. And a check can
 * read what an earlier check found, which is how similarity uses the
 * identification without calling Pl@ntNet a second time.
 */
export interface CheckContext {
  /** The measured video, or null when the round has none. */
  video(): Promise<VideoAnalysis | null>;
  /** Up to `max` JPEGs of the subject, sized for a model: the photo, else video frames. */
  images(max: number): Promise<Buffer[]>;
  /** What a check earlier in this run found, or its stored finding. */
  resultOf(checkId: string): CheckResult | null;
}

/**
 * The code behind one published check.
 *
 * Its id must match an entry in CHECKS in @repo/shared, and the version is read
 * from there rather than restated here, which keeps one place to bump when the
 * code changes, next to the description the public reads.
 *
 * A check reports what it measured. It never approves, rejects or pays; the
 * policy decides what a failure means and an officer decides the round.
 */
export interface CheckImplementation {
  id: string;
  run(
    evidence: RoundEvidence,
    params: Record<string, number | string | boolean>,
    context: CheckContext,
  ): Promise<CheckResult>;
}
