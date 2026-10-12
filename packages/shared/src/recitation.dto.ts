import { z } from 'zod';

/**
 * Paani Baawni recitation: the user recites a random sample of stanzas, one
 * short video each, and a background worker checks that each clip is the
 * stanza it claims to be. The result comes back within a day.
 *
 * Statuses, in order:
 *   recording   stanzas assigned, clips being uploaded
 *   queued      submitted, waiting for the worker
 *   processing  the worker has claimed it
 *   passed      every clip matched its stanza; waiting for an officer to approve
 *   review      the worker could not decide (borderline score, or it kept failing)
 *   failed      at least one clip clearly did not match; the user may try again
 *   approved    an officer approved; the reward was credited
 *   rejected    an officer rejected
 */
export const RECITATION_STATUSES = [
  'recording', 'queued', 'processing', 'passed', 'review', 'failed', 'approved', 'rejected',
] as const;
export type RecitationStatus = (typeof RECITATION_STATUSES)[number];

/** How many stanzas one attempt asks for. A random sample keeps checking cheap while still
 *  catching skipped stanzas: with 8 of 27 asked, someone who skipped 5 is caught 86% of the time. */
export const RECITATION_SAMPLE_SIZE = 8;

/** Longest clip the app records for one stanza, in seconds. A stanza takes about 15 s. */
export const RECITATION_CLIP_SECONDS = 25;

export const SubmitRecitationSchema = z.object({
  clips: z
    .array(
      z.object({
        stanza: z.string().min(1, 'Each clip needs the stanza it is for'),
        key: z.string().min(1, 'Each clip needs its uploaded video'),
      }),
    )
    .min(1, 'Upload at least one stanza'),
});
export type SubmitRecitationDto = z.infer<typeof SubmitRecitationSchema>;

export const ReviewRecitationSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED'], { message: 'Choose approve or reject' }),
  reason: z.string().max(500, 'Keep the reason under 500 characters').optional(),
});
export type ReviewRecitationDto = z.infer<typeof ReviewRecitationSchema>;

/** What the worker wrote for one clip. */
export interface RecitationClipResult {
  stanza: string;
  outcome: 'pass' | 'fail' | 'borderline' | 'error';
  score?: number;
  decoyMax?: number;
  detail: string;
}

export interface RecitationAttemptDto {
  id: string;
  status: RecitationStatus;
  stanzas: { id: string; lines: string[] }[];
  clips: { stanza: string; key: string }[];
  results: RecitationClipResult[];
  reason: string | null;
  reward: number;
  createdAt: string;
  submittedAt: string | null;
  checkedAt: string | null;
  decidedAt: string | null;
}
