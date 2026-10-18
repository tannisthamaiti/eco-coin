import { z } from 'zod';

/**
 * Mini-app verifier: a submission is checked by an LLM using ONE master prompt
 * per activity version, filled with the event's drive option (neem tree
 * drive, apple tree drive, afforestation drive, ...) and the submission's own
 * details and history. Prompts, event options, submissions and verdicts live in
 * Cloudflare R2; a small index table in Postgres mirrors them for queries.
 *
 * A submission is identified by (participationId, seqNum). Sending the same
 * one twice returns the first result; different data under the same seqNum is
 * refused.
 */

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const id = (what: string) => z.string().regex(ID, `${what} may use letters, digits, - and _ only`);

/** One drive option an organiser offers in an event. */
export const EventOptionSchema = z.object({
  id: id('Option id'),
  label: z.object({
    en: z.string().min(1, 'The option needs an English name').max(80),
    hi: z.string().max(80).default(''),
  }),
  /**
   * What the check should look for, in plain words. In v1 it goes into the
   * master prompt as data; from v2 it is the organiser's instruction for this
   * drive (only admins can write it), e.g. "count the eggplant plants".
   */
  description: z.string().min(10, 'Describe what a genuine submission shows (10+ characters)').max(1000),
  /**
   * How submissions for this option are checked. "llm": the vision model looks at
   * the photos or video frames, at once. "recitation": the whole video's audio is
   * checked against the Paani Baawni stanzas by the recitation worker on Hetzner,
   * in the background (result within 24 hours).
   */
  check: z.enum(['llm', 'recitation']).default('llm'),
});
export type EventOption = z.infer<typeof EventOptionSchema>;

export const SaveEventSchema = z.object({
  options: z.array(EventOptionSchema).min(1, 'Add at least one option').max(20, 'At most 20 options'),
});
export type SaveEventDto = z.infer<typeof SaveEventSchema>;

export const SubmissionEnvelopeSchema = z.object({
  meta: z.object({
    eventId: id('eventId'),
    activityVersion: id('activityVersion'),
    participationId: id('participationId'),
    seqNum: z.number().int('seqNum must be a whole number').min(1, 'seqNum starts at 1').max(999999),
    optionId: id('optionId'),
  }),
  data: z.record(z.string(), z.unknown()),
});
export type SubmissionEnvelope = z.infer<typeof SubmissionEnvelopeSchema>;

/** What the LLM must answer with. Anything else is retried once, then becomes UNCERTAIN. */
export const LlmVerdictSchema = z.object({
  result: z.enum(['PASS', 'FAIL', 'UNCERTAIN']),
  score: z.number().min(0).max(1),
  reasons: z.array(z.string().min(1).max(300)).min(1).max(5),
  /** v2: how many plants the frames show, when the organiser asked for a count. */
  count: z.number().int().min(0).nullable().optional(),
  /** v2: short answers to the organiser's other instructions. */
  findings: z.array(z.string().min(1).max(300)).max(5).optional(),
});
export type LlmVerdict = z.infer<typeof LlmVerdictSchema>;

/** A stored verdict: the LLM's answer plus exactly what it was based on. */
export interface VerifierVerdict extends LlmVerdict {
  model: string;
  /** sha256 of system prompt + master prompt for the version. */
  promptSha256: string;
  /** sha256 of the event option the submission was judged against. */
  optionSha256: string;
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

export interface VerifierEvent {
  eventId: string;
  template: string;
  version: string;
  options: EventOption[];
  savedAt: string;
  publishedAt?: string;
  optionsSha256?: string;
}
