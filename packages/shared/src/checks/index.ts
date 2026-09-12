/**
 * Verification checks, published as rules rather than buried in code.
 *
 * The authorisation document asks for this twice without saying how to build
 * it. Its plain-language section 6 says the verification logic must be public
 * and inspectable, and its worked examples only ever say "a verifier
 * approves". This file is the public half: what each check measures, which
 * activity runs it, and what a failure does. The code behind each check lives
 * in the API, and the API refuses to start unless the two agree.
 *
 * THREE COMPONENTS, REUSED BY EVERY ACTIVITY
 *
 *   media.video       is it a real 30-second video
 *   vision.identify   what is in the picture: a tree, rubbish, anything
 *   match.similarity  has this been seen before, or does it match its own past
 *
 * None of them knows about trees. The subject is a parameter, so tree
 * plantation and garbage detection run the same three checks with different
 * settings. That is the same pattern as the policy engine in the document's
 * section 3.1: one runner, one policy document per activity.
 *
 * A CHECK NEVER DECIDES. It produces a finding for the officer. A check that
 * approved on its own would make the team's code a hidden approval layer,
 * which the document's section 5 rules out.
 */

export type EvidenceKind = 'photo' | 'video' | 'document';

export type CheckDefinition = {
  /** Stable identifier, recorded on every finding. */
  id: string;
  /**
   * Bumped whenever what the check does changes. A stored finding is only
   * reused while its version matches, so changing a check runs it again rather
   * than leaving old answers standing under a new rule.
   */
  version: string;
  /** What the reviewer reads. */
  label: string;
  /** What it measures, in plain words. This is the published rule. */
  description: string;
  accepts: EvidenceKind[];
  /**
   * True only when a failure is proof on its own, with no judgement involved:
   * a 12-second video is not 30 seconds. Only a conclusive check may block a
   * submission. Everything else may only flag it, because a model that rejects
   * an honest household leaves them no one to argue with.
   */
  conclusive: boolean;
};

export const CHECKS = {
  'media.video': {
    id: 'media.video',
    version: '1.0.0',
    label: '30-second video',
    description:
      'Downloads the video, measures how long it runs and checks it is 30 seconds, ' +
      'within two seconds either way. Saves four still frames from across the clip ' +
      'for the reviewer and for the checks that follow.',
    accepts: ['video'],
    conclusive: true,
  },
  'vision.identify': {
    id: 'vision.identify',
    // 1.1.0: when the subject is absent, the vision model also names what the
    // photo shows. 1.0.0 said only "not recognised".
    version: '1.1.0',
    label: 'What is in the picture',
    description:
      'Identifies the subject in the photo, or in frames from the video. Trees go to ' +
      'Pl@ntNet, a plant identification service run by public research institutes. ' +
      'Other subjects, such as garbage, go to a vision model on Cerebras, and so do ' +
      'trees when Pl@ntNet is not set up. The finding names which one answered, and ' +
      'when the subject is not there, the vision model says what the photo shows instead.',
    accepts: ['photo', 'video'],
    // A model's opinion, and weak on young saplings, which are exactly what a
    // new plantation photographs.
    conclusive: false,
  },
  'match.similarity': {
    id: 'match.similarity',
    version: '1.0.0',
    label: 'Seen before?',
    description:
      'Finds earlier submissions that could show the same thing: earlier rounds of the ' +
      'same claim, anything submitted nearby, and near-identical images. Each pair goes ' +
      'to a vision model on Cerebras with what Pl@ntNet or the model identified in each, ' +
      'and the distance and time between them. Flags a claim that may not match its own ' +
      "earlier rounds, or may match someone else's.",
    accepts: ['photo', 'video'],
    // Two saplings in one yard look alike, and a household plants several.
    conclusive: false,
  },
} as const satisfies Record<string, CheckDefinition>;

export type CheckId = keyof typeof CHECKS;

export function getCheckDefinition(id: string): CheckDefinition | undefined {
  return (CHECKS as Record<string, CheckDefinition>)[id];
}

export type PolicyEntry = {
  check: CheckId;
  /** block stops the submission, flag puts the finding in front of the officer. */
  onFail: 'block' | 'flag';
  params?: Record<string, number | string | boolean>;
};

/**
 * Which checks each activity version runs, in order. Order matters: the
 * identification reads the video's frames, and the similarity check reads the
 * identification.
 */
const CHECK_POLICIES: Record<string, PolicyEntry[]> = {
  TREE_PLANTATION_0_1: [
    // Only runs when the household attached a video. The video is optional,
    // so its absence is "skipped", never a failure.
    { check: 'media.video', onFail: 'flag', params: { seconds: 30, toleranceSeconds: 2, frames: 4 } },
    // A low bar on purpose. Pl@ntNet scores species, not "is this a plant",
    // and a sapling in a grow bag rarely scores high as any species. Its
    // rejection of a non-plant image is the useful signal.
    { check: 'vision.identify', onFail: 'flag', params: { subject: 'tree', minScore: 0.05 } },
    // 5 bits, measured on real submissions: the same photo recompressed or
    // resized lands at 0 to 2 differing bits, two different photos sharing a
    // background at 7. 25 m separates neighbouring plots while still catching
    // the same tree under GPS drift.
    {
      check: 'match.similarity',
      onFail: 'flag',
      params: { subject: 'tree', maxBits: 5, maxMetres: 25, maxCandidates: 3 },
    },
  ],

  GREEN_OLYMPIAD_0_1: [
    // The fraud here is one confirmation screenshot forwarded around a class.
    // No place search: a website registration has no location, and a
    // proximity rule over a whole school would flag every honest classmate.
    {
      check: 'match.similarity',
      onFail: 'flag',
      params: { subject: 'registration confirmation screenshot', maxBits: 5, maxMetres: 0, maxCandidates: 3 },
    },
  ],

  // Garbage detection is not built as an activity yet. Its policy is published
  // now because it needs no new checks: the same three components with a
  // different subject. When the activity is created with this identifier and
  // version, it inherits these checks without any change to the API.
  GARBAGE_DETECTION_0_1: [
    { check: 'media.video', onFail: 'flag', params: { seconds: 30, toleranceSeconds: 2, frames: 4 } },
    { check: 'vision.identify', onFail: 'flag', params: { subject: 'garbage', minScore: 0.3 } },
    // Wider than for trees: a dump site is larger than a sapling, and two
    // reports 40 m apart are often the same pile.
    {
      check: 'match.similarity',
      onFail: 'flag',
      params: { subject: 'garbage dump', maxBits: 5, maxMetres: 50, maxCandidates: 3 },
    },
  ],
};

/**
 * The checks an activity version runs, in order. An empty list means this
 * activity is not checked, which a reviewer must be told rather than shown as
 * a clean result.
 */
export function getCheckPolicy(typeIdentifier: string, version: string): PolicyEntry[] {
  const key = `${typeIdentifier}_${version.replace(/\./g, '_')}`;
  return CHECK_POLICIES[key] ?? [];
}

/** Every activity key with a policy. */
export function checkPolicyKeys(): string[] {
  return Object.keys(CHECK_POLICIES);
}

/**
 * Problems with the published policies. Empty when they are sound.
 *
 * The API refuses to start while this returns anything, so a policy that lets
 * a model block a household fails at deploy time in front of a developer,
 * rather than at submission time in front of a household.
 */
export function policyProblems(): string[] {
  const problems: string[] = [];
  for (const [key, entries] of Object.entries(CHECK_POLICIES)) {
    const seen = new Set<string>();
    for (const entry of entries) {
      const def = getCheckDefinition(entry.check);
      if (!def) {
        problems.push(`${key}: unknown check "${entry.check}"`);
        continue;
      }
      if (seen.has(entry.check)) problems.push(`${key}: "${entry.check}" listed twice`);
      seen.add(entry.check);
      if (entry.onFail === 'block' && !def.conclusive) {
        problems.push(`${key}: "${entry.check}" is not conclusive, so it may only flag, never block`);
      }
    }
  }
  return problems;
}

/**
 * pass     the check ran and found nothing wrong
 * fail     the check ran and found something (what happens next is onFail)
 * skipped  the check did not apply: no video, not switched on, still processing
 * error    the check tried and broke, so nothing is known
 *
 * skipped and error are never a pass. A reviewer who reads "not checked" as
 * "checked and clean" is how an unchecked submission gets approved.
 */
export type FindingOutcome = 'pass' | 'fail' | 'skipped' | 'error';

export type Finding = {
  checkId: string;
  checkVersion: string;
  outcome: FindingOutcome;
  /** 0 to 1 where the check has a confidence, otherwise null. */
  score: number | null;
  /** One plain sentence for the reviewer. */
  detail: string;
  data?: Record<string, unknown>;
};

/** What the reviewer's screen receives for one round. */
export type RoundCheckReport = {
  /** False when no such round could be found. */
  recorded: boolean;
  /**
   * True when checks were still running as this report was made. Checks
   * without a final answer yet have a null finding.
   */
  running?: boolean;
  checks: {
    checkId: string;
    checkVersion: string;
    label: string;
    description: string;
    onFail: 'block' | 'flag';
    finding: Finding | null;
  }[];
};
