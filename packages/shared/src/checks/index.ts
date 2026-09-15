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
 * FIVE COMPONENTS, REUSED BY EVERY ACTIVITY
 *
 *   media.video       is it a real 30-second video
 *   media.photoDate   was the photo taken recently, by the date saved in it
 *   vision.identify   what is in the picture: a tree, rubbish, anything
 *   match.similarity  has this been seen before, or does it match its own past
 *   match.growth      has it grown since the last approved round
 *
 * None of them knows about trees. The subject is a parameter, so tree
 * plantation and garbage detection run the same checks with different
 * settings. That is the same pattern as the policy engine in the document's
 * section 3.1: one runner, one policy document per activity.
 *
 * A CHECK NEVER DECIDES. It produces a finding. For most activities an officer
 * decides. For an activity whose published approval rule is automatic (see
 * getApprovalRule below), the rule decides, and only in one direction: every
 * check passed, so the round is approved. A failed, skipped or broken check
 * never rejects anyone; it sends the round to an officer. That keeps the
 * document's section 5 true: the rule is public, it applies to every household
 * the same way, and no hidden judgement can refuse a claim.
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
    // 1.2.0: the vision model also gives the Latin name of each plant it names,
    // so a reviewer sees the species, not only "a leafy plant".
    version: '1.2.0',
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
    // 1.1.0: an activity can limit how many of the claim's own earlier rounds
    // are compared (ownRounds). Waste disposal sets it to 0, because each round
    // is a new disposal rather than the same thing photographed again.
    // 1.2.0: the nearby search only looks at the same activity. A household's
    // waste photo from the same spot was being compared with its tree.
    version: '1.2.0',
    label: 'Seen before?',
    description:
      'Finds earlier submissions that could show the same thing: earlier rounds of the ' +
      'same claim, anything from the same activity submitted nearby, and near-identical ' +
      'images from any activity. Each pair goes ' +
      'to a vision model on Cerebras with what Pl@ntNet or the model identified in each, ' +
      'and the distance and time between them. Flags a claim that may not match its own ' +
      "earlier rounds, or may match someone else's. An activity whose rounds are each " +
      'a new thing can switch off the comparison with its own earlier rounds.',
    accepts: ['photo', 'video'],
    // Two saplings in one yard look alike, and a household plants several.
    conclusive: false,
  },
  'match.growth': {
    id: 'match.growth',
    version: '1.0.0',
    label: 'Grown since last time?',
    description:
      'Compares frames from this video with frames from the last approved round of the ' +
      'same claim. A vision model on Cerebras judges whether the subject looks bigger, ' +
      'about the same, or smaller, sizing it against things in the background that do ' +
      'not grow, such as a wall, fence, pot or door. It gives a comparison, not ' +
      'measurements, and says when it cannot tell. Flags a subject that looks smaller, ' +
      'or shows no visible growth over a long period.',
    accepts: ['photo', 'video'],
    // Phone videos are shot from different distances and angles, so size is
    // judged, not measured. A model's opinion, never proof.
    conclusive: false,
  },
  'media.photoDate': {
    id: 'media.photoDate',
    version: '1.0.0',
    label: 'Taken recently?',
    description:
      'Reads the date the phone saved in the photo and checks it was taken within the ' +
      'allowed hours before the round was sent. The date is read from the stored photo, ' +
      'or, when the file has none, from the original on the phone before it was ' +
      'compressed. A photo chosen from the gallery with no date, as is usual for ' +
      'screenshots and downloaded or forwarded images, is flagged. A photo taken with ' +
      "the app's camera passes when it has no date, because it was taken while sending.",
    accepts: ['photo'],
    // A photo's date can be edited, and honest photos often carry none, so a
    // failure is a reason for an officer to look, not proof of anything.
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
    // Every tree round is a 30-second video, with no photo. This measures it
    // and saves the four frames the next checks look at instead of a photo.
    // A round sent by an older app with only a photo is still checked, and
    // this reports it as skipped.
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
    // Two frames from each round keep the model call small. "No visible
    // growth" is only flagged after 90 days, the upkeep window: a sapling can
    // look unchanged for weeks, and a test round minutes apart always will.
    {
      check: 'match.growth',
      onFail: 'flag',
      params: { subject: 'tree', framesPerRound: 2, flagNoGrowthAfterDays: 90 },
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

  // Approved automatically when every one passes (see APPROVAL_RULES), so each
  // has to be able to answer quickly and none may be skipped silently.
  WASTE_DISPOSAL_0_1: [
    // First, because it is cheap and a photo can now come from the gallery. An
    // old photo, or one with no date, is not paid at once; it goes to an
    // officer. 24 hours allows a disposal photographed in the evening and sent
    // the next morning. The time zone is used only for a photo that records a
    // time but not its zone, and this activity runs in India.
    { check: 'media.photoDate', onFail: 'flag', params: { maxAgeHours: 24, timezone: '+05:30' } },
    // Higher bar than for trees. A pass here releases money without an
    // officer, so a vague "maybe" must go to a person instead.
    { check: 'vision.identify', onFail: 'flag', params: { subject: 'waste disposal', minScore: 0.5 } },
    // Image re-use only. No place search: many households use the same bin, so
    // "photographed at the same spot" is normal, not suspicious. No comparison
    // with the household's own earlier rounds either: every round is a new
    // disposal, and two photos of the same bin on different days look alike.
    // A near-identical image, from anyone, is what still gets caught.
    {
      check: 'match.similarity',
      onFail: 'flag',
      params: { subject: 'waste disposal', maxBits: 5, maxMetres: 0, maxCandidates: 3, ownRounds: 0 },
    },
  ],

  // Garbage detection is not built as an activity yet. Its policy is published
  // now because it needs no new checks: the same components with a different
  // subject. When the activity is created with this identifier and version, it
  // inherits these checks without any change to the API.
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
 * Who approves a round.
 *
 *   officer    every round waits for an officer. The default.
 *   automatic  a round is approved the moment every check in the activity's
 *              policy passes, and its reward is paid. Anything else, a failed
 *              check, a skipped one, one that broke, or a household over the
 *              daily limit, leaves the round for an officer. It never rejects.
 */
export type ApprovalRule = {
  mode: 'officer' | 'automatic';
  /**
   * Automatic approvals per household per day (UTC). Past it, rounds wait for
   * an officer again. A cap on how much a fault in a model, or a household
   * that has found a way past the checks, can pay out before a person looks.
   */
  dailyLimit?: number;
};

const APPROVAL_RULES: Record<string, ApprovalRule> = {
  // A disposal happens in a moment and is worth a small sum, so a household
  // should not wait a day for an officer. Three a day covers an honest
  // household's real disposals and bounds the rest.
  WASTE_DISPOSAL_0_1: { mode: 'automatic', dailyLimit: 3 },
};

export function getApprovalRule(typeIdentifier: string, version: string): ApprovalRule {
  const key = `${typeIdentifier}_${version.replace(/\./g, '_')}`;
  return APPROVAL_RULES[key] ?? { mode: 'officer' };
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

  for (const [key, rule] of Object.entries(APPROVAL_RULES)) {
    if (rule.mode !== 'automatic') continue;
    // Automatic approval with nothing checked would pay for any photo at all.
    if (!(CHECK_POLICIES[key]?.length)) {
      problems.push(`${key}: automatic approval needs at least one check to pass`);
    }
    if (!rule.dailyLimit || rule.dailyLimit < 1) {
      problems.push(`${key}: automatic approval needs a daily limit`);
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
