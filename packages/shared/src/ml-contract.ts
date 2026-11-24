import { z } from 'zod';

/**
 * ML verifier contract v1 (apps/verifier-contract on master is the FastAPI reference).
 * Only what the recital worker queue needs today: the CheckResult the worker posts,
 * and the shapes of the claim, heartbeat and result calls. Field names are camelCase,
 * times ISO-8601 UTC, scores 0..1. Fields may be added within v1, never removed.
 */

export const ML_CONTRACT_VERSION = '1';

/** jobId = <our job id>:<stage>, stable across attempts. */
export const ML_JOB_ID = /^[A-Za-z0-9_-]{1,64}:[a-z0-9_.-]{1,64}$/;

export const ReasonCodeSchema = z.enum([
  'COUNT_OK', 'NO_PLANT_DETECTED', 'COUNT_BELOW_MIN', 'SPECIES_MISMATCH', 'SCREEN_RECAPTURE',
  'TOO_BLURRY', 'TOO_DARK', 'DIFFERENT_SITE', 'STRUCTURE_NOT_FOUND',
  'RECITAL_OK', 'LOW_COVERAGE', 'OUT_OF_ORDER', 'NO_SPEECH', 'WRONG_TEXT', 'NOISY_AUDIO',
  'NO_FACE', 'PLAYBACK_SUSPECTED',
  'CHECK_FAILED',
]);

const ReasonSchema = z.object({
  code: ReasonCodeSchema,
  text: z.object({ en: z.string().max(500), hi: z.string().max(500).optional().default('') }),
});

const StanzaMetricSchema = z.object({
  index: z.number().int().min(1),
  status: z.enum(['heard', 'weak', 'missed']),
  score: z.number().min(0).max(1).nullable().optional(),
  startMs: z.number().int().min(0).nullable().optional(),
  /** Additive in v1: our stanza id and the raw alignment scores, for the audit record. */
  stanzaId: z.string().max(16).optional(),
  logScore: z.number().optional(),
  decoyMax: z.number().optional(),
});

const GazeSchema = z.object({
  facePct: z.number().optional(),
  awayPct: z.number().optional(),
  stanzaGlancePct: z.number().optional(),
  noFace: z.boolean().optional(),
  flag: z.boolean().optional(),
  error: z.string().max(300).optional(),
});

export const RecitationMetricsSchema = z.object({
  kind: z.literal('recitation'),
  stanzasTotal: z.number().int().min(0),
  stanzasHeard: z.number().int().min(0),
  coverage: z.number().min(0).max(1),
  inOrder: z.boolean(),
  perStanza: z.array(StanzaMetricSchema).max(100),
  /** Additive in v1: where the singer looked, and a sound fingerprint for "sent before?". */
  gaze: GazeSchema.optional(),
  audioPrint: z.string().max(200_000).regex(/^[A-Za-z0-9+/]*={0,2}$/).optional(),
});

const ImageMetricsSchema = z.object({
  kind: z.enum(['image_assess', 'video_assess']),
  count: z.number().int().nullable().optional(),
}).passthrough();

export const CheckResultSchema = z.object({
  contractVersion: z.literal(ML_CONTRACT_VERSION),
  jobId: z.string().regex(ML_JOB_ID),
  status: z.enum(['completed', 'retryable_error', 'permanent_error']),
  result: z.object({
    suggestedOutcome: z.enum(['PASS', 'FAIL', 'UNCERTAIN']),
    score: z.number().min(0).max(1),
    reasons: z.array(ReasonSchema).min(1).max(5),
    metrics: z.union([RecitationMetricsSchema, ImageMetricsSchema]),
    flags: z.array(z.string().max(40)).max(20).optional().default([]),
  }).optional(),
  error: z.object({
    code: z.enum(['MEDIA_UNREADABLE', 'MEDIA_EXPIRED_URL', 'UNSUPPORTED_CODEC', 'MODEL_NOT_FOUND', 'OVERLOADED', 'TIMEOUT']),
    message: z.string().max(1000),
  }).optional(),
  model: z.object({ id: z.string().max(80), version: z.string().max(40), weightsSha256: z.string().max(64).optional() }),
  rawOutputSha256: z.string().regex(/^[0-9a-f]{64}$/),
  timing: z.object({ queuedMs: z.number().optional(), inferenceMs: z.number().optional() }).optional(),
  cost: z.record(z.number()).optional(),
  checkedAt: z.string().max(40),
}).superRefine((v, ctx) => {
  if (v.status === 'completed' && !v.result) ctx.addIssue({ code: 'custom', message: 'status completed needs result' });
  if (v.status !== 'completed' && !v.error) ctx.addIssue({ code: 'custom', message: `status ${v.status} needs error` });
});
export type CheckResultDto = z.infer<typeof CheckResultSchema>;
export type RecitationMetrics = z.infer<typeof RecitationMetricsSchema>;

export const MlClaimSchema = z.object({
  kinds: z.array(z.enum(['image_assess', 'video_assess', 'recitation'])).min(1).default(['recitation']),
  max: z.number().int().min(1).max(4).default(1),
});

export const MlHeartbeatSchema = z.object({ leaseToken: z.string().min(8).max(100) });

export const MlResultPostSchema = z.object({
  leaseToken: z.string().min(8).max(100),
  result: CheckResultSchema,
});
export type MlResultPostDto = z.infer<typeof MlResultPostSchema>;
