import { z } from 'zod';

/**
 * Mini-app verifier: a submission is checked by an LLM using a prompt picked
 * by the activity version and the drive the user joined (neem tree drive,
 * apple tree drive, afforestation drive, ...). Prompts, submissions and
 * verdicts live in Cloudflare R2, so the verifier does not depend on the
 * database.
 *
 * A submission is identified by (participationId, seqNum). Sending the same
 * one twice returns the first result; sending different data under the same
 * seqNum is refused.
 */

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const SubmissionEnvelopeSchema = z.object({
  meta: z.object({
    eventId: z.string().regex(ID, 'eventId may use letters, digits, - and _ only'),
    activityVersion: z.string().regex(ID, 'activityVersion may use letters, digits, - and _ only'),
    participationId: z.string().regex(ID, 'participationId may use letters, digits, - and _ only'),
    seqNum: z.number().int('seqNum must be a whole number').min(1, 'seqNum starts at 1').max(999999),
    drive: z.string().regex(ID, 'drive may use letters, digits, - and _ only'),
  }),
  data: z.record(z.string(), z.unknown()),
});
export type SubmissionEnvelope = z.infer<typeof SubmissionEnvelopeSchema>;

/** What the LLM must answer with. Anything else is retried once, then becomes UNCERTAIN. */
export const LlmVerdictSchema = z.object({
  result: z.enum(['PASS', 'FAIL', 'UNCERTAIN']),
  score: z.number().min(0).max(1),
  reasons: z.array(z.string().min(1).max(300)).min(1).max(5),
});
export type LlmVerdict = z.infer<typeof LlmVerdictSchema>;

/** A stored verdict: the LLM's answer plus what it was based on. */
export interface VerifierVerdict extends LlmVerdict {
  model: string;
  promptSha256: string;
  /** Keys of the past submissions the LLM was shown, oldest first. */
  historyKeys: string[];
  rawOutputSha256: string;
  checkedAt: string;
}

export interface VerifierSubmissionStatus {
  status: 'checking' | 'checked';
  submittedAt: string;
  verdict?: VerifierVerdict;
}

/** One choice the mini-app can offer, e.g. "Neem tree drive". */
export interface VerifierDriveOption {
  id: string;
  label: { en: string; hi: string };
}
