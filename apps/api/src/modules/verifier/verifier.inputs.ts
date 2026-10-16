import type { SubmissionEnvelope } from "@repo/shared";

/** One earlier PASSED submission of the same participation, as the LLM sees it. */
export interface PastRecord {
  key: string;
  seqNum: number;
  submittedAt: string;
  drive: string;
  summary: Record<string, unknown>;
  reasons: string[];
}

export interface BuiltInputs {
  /** Values for the {{placeholders}} in the drive's prompt. */
  vars: Record<string, string>;
  /** Photos to show the model. Only hosts on the allow list are fetched. */
  imageUrls: string[];
}

export type InputBuilder = (args: {
  envelope: SubmissionEnvelope;
  driveLabel: string;
  history: PastRecord[];
}) => BuiltInputs;

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Tree plantation, version v1. A pure function: the same submission and
 * history always give the same inputs, so a verdict can be traced to exactly
 * what the model was shown.
 *
 * User-written text only ever lands inside the JSON data blocks of the
 * prompt, never in its instructions.
 */
const treePlantationV1: InputBuilder = ({ envelope, driveLabel, history }) => {
  const d = envelope.data;
  const loc = (d.location ?? {}) as Record<string, unknown>;
  const submission = {
    seqNum: envelope.meta.seqNum,
    species: str(d.species, 80),
    treeCount: num(d.treeCount),
    plantedOn: str(d.plantedOn, 30),
    location: { lat: num(loc.lat), lng: num(loc.lng) },
    photos: Array.isArray(d.photoUrls) ? Math.min(d.photoUrls.length, 3) : 0,
    notes: str(d.notes, 500),
  };
  return {
    vars: {
      drive: driveLabel,
      submission: JSON.stringify(submission, null, 2),
      history: history.length
        ? JSON.stringify(history.map((h) => ({ seqNum: h.seqNum, submittedAt: h.submittedAt, ...h.summary })), null, 2)
        : "[] (this is the first checked submission of this participation)",
    },
    imageUrls: Array.isArray(d.photoUrls) ? d.photoUrls.filter((u): u is string => typeof u === "string").slice(0, 3) : [],
  };
};

/** What a stored submission contributes to the history of later ones. */
export function summarise(envelope: SubmissionEnvelope): Record<string, unknown> {
  const d = envelope.data;
  const loc = (d.location ?? {}) as Record<string, unknown>;
  return {
    drive: envelope.meta.drive,
    species: str(d.species, 80),
    treeCount: num(d.treeCount),
    plantedOn: str(d.plantedOn, 30),
    location: { lat: num(loc.lat), lng: num(loc.lng) },
  };
}

/** Keyed "<template>@<version>". A new version that changes inputs adds a new builder here. */
const BUILDERS: Record<string, InputBuilder> = {
  "tree_plantation@v1": treePlantationV1,
};

export function inputBuilderFor(template: string, version: string): InputBuilder | undefined {
  return BUILDERS[`${template}@${version}`];
}

/** Fills {{name}} placeholders. An unknown placeholder becomes empty. */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) => vars[name] ?? "");
}
