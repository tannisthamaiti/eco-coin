import type { EventOption, SubmissionEnvelope } from "@repo/shared";

/** One earlier PASSED submission of the same participation, as the LLM sees it. */
export interface PastRecord {
  key: string;
  seqNum: number;
  submittedAt: string;
  summary: Record<string, unknown>;
  reasons: string[];
  /** v2: the count the model gave that round, so a jump stands out. */
  count?: number | null;
}

export interface BuiltInputs {
  /** Values for the {{placeholders}} in the master prompt. */
  vars: Record<string, string>;
  /** Photos to show the model. */
  imageUrls: string[];
}

export type InputBuilder = (args: {
  envelope: SubmissionEnvelope;
  option: EventOption;
  history: PastRecord[];
}) => BuiltInputs;

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Species and tree count are optional: when the app does not ask for them the drive option alone sets what to look for. */
const claims = (d: Record<string, unknown>) => {
  const species = str(d.species, 80), treeCount = num(d.treeCount);
  return { ...(species ? { species } : {}), ...(treeCount !== null && treeCount > 0 ? { treeCount } : {}) };
};

/**
 * Tree plantation, version v1. A pure function: the same submission, option and
 * history always give the same inputs, so a verdict can be traced to exactly
 * what the model was shown.
 *
 * Everything here lands inside the master prompt's data blocks, never in its
 * instructions: the option text is written by the organiser, the submission by
 * the user, and neither may change the rules.
 */
const treePlantationV1: InputBuilder = ({ envelope, option, history }) => {
  const d = envelope.data;
  const loc = (d.location ?? {}) as Record<string, unknown>;
  const submission = {
    seqNum: envelope.meta.seqNum,
    ...claims(d),
    plantedOn: str(d.plantedOn, 30),
    location: { lat: num(loc.lat), lng: num(loc.lng) },
    photos: Array.isArray(d.photoUrls) ? Math.min(d.photoUrls.length, 3) : 0,
    // e.g. "3 frames from a 30-second video": tells the model the pictures are one clip, not separate photos
    media: str(d.media, 80),
    notes: str(d.notes, 500),
  };
  return {
    vars: {
      drive: option.label.en,
      option: JSON.stringify({ name: option.label.en, lookFor: option.description }, null, 2),
      submission: JSON.stringify(submission, null, 2),
      history: history.length
        ? JSON.stringify(history.map((h) => ({ seqNum: h.seqNum, submittedAt: h.submittedAt, ...h.summary, ...(typeof h.count === "number" ? { count: h.count } : {}) })), null, 2)
        : "[] (this is the first checked submission of this participation)",
    },
    imageUrls: Array.isArray(d.photoUrls) ? d.photoUrls.filter((u): u is string => typeof u === "string").slice(0, 3) : [],
  };
};

/**
 * Tree plantation (any plant drive), version v2. The organiser's text for the
 * option is an instruction, not data: only admins write it. The user's
 * submission and history stay in data blocks.
 */
const treePlantationV2: InputBuilder = (input) => {
  const v1 = treePlantationV1(input);
  return { ...v1, vars: { ...v1.vars, option: input.option.label.en, instructions: input.option.description } };
};

/** What a stored submission contributes to the history of later ones. */
export function summarise(envelope: SubmissionEnvelope): Record<string, unknown> {
  const d = envelope.data;
  const loc = (d.location ?? {}) as Record<string, unknown>;
  return {
    optionId: envelope.meta.optionId,
    ...claims(d),
    plantedOn: str(d.plantedOn, 30),
    location: { lat: num(loc.lat), lng: num(loc.lng) },
  };
}

/** Keyed "<template>@<version>". A new version that changes inputs adds a new builder here. */
const BUILDERS: Record<string, InputBuilder> = {
  "tree_plantation@v1": treePlantationV1,
  "tree_plantation@v2": treePlantationV2,
};

export function inputBuilderFor(template: string, version: string): InputBuilder | undefined {
  return BUILDERS[`${template}@${version}`];
}

/** Fills {{name}} placeholders. An unknown placeholder becomes empty. */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) => vars[name] ?? "");
}
