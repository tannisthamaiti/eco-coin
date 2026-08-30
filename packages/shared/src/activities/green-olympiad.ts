/**
 * TERI Green Olympiad -- a school registration, not a tree.
 *
 * The scheme's other activity rewards an ongoing obligation: a tree must be
 * photographed again and again or its token lapses. This one rewards a single
 * verifiable fact -- a student registered for the olympiad at
 * https://terigreenolympiad.com -- which is true once and stays true.
 *
 * That difference drives every decision below:
 *
 *   ONE ROUND, NOT MANY. There is no upkeep window and nothing to re-prove.
 *   A registration cannot lapse, so the token model that expires trees must
 *   not be applied here.
 *
 *   NO GPS. A registration happens on a website. Demanding coordinates would
 *   record where a child was sitting when they uploaded a screenshot, which is
 *   more personal data than the scheme needs and proves nothing about the
 *   registration.
 *
 *   PROXIMITY DUPLICATE CHECKS ARE MEANINGLESS HERE and are deliberately not
 *   configured -- see duplicate-check.ts. Image hashing still matters: the same
 *   confirmation screenshot forwarded between classmates is the obvious fraud,
 *   and it is exactly what a perceptual hash catches.
 *
 * REWARD SCALE, worth stating plainly: 100000 is four orders of magnitude above
 * a tree (10-20). Whether the two should share one currency at all is a policy
 * question for the scheme's owners, not a technical one -- but as written, one
 * registration is worth more than five thousand trees. The value is an event
 * field with this default, so an organiser can set it per olympiad.
 */

export const GreenOlympiadActivityType = {
  typeIdentifier: 'GREEN_OLYMPIAD',
  name: 'Green Olympiad',
  description:
    'TERI Green Olympiad for schools. Register at terigreenolympiad.com and upload proof of registration.',
};

export const GreenOlympiadVersion0_1 = {
  typeIdentifier: GreenOlympiadActivityType.typeIdentifier,
  version: '0.1',
  name: 'Green Olympiad v0.1',
  description:
    'School olympiad registration, rewarded once per student on proof of registration.',

  /** What the organiser fills in when creating an olympiad event. */
  creationSchema: {
    type: 'object',
    required: ['rewards', 'eligibility'],
    properties: {
      // One registration, one payment. Left at 1 and not presented as a
      // per-tree style ceiling, because a student cannot register twice.
      maxTokensPerProfile: {
        type: 'number',
        title: 'Maximum registrations rewarded per student',
        description: 'A student registers once, so this is normally 1.',
        default: 1,
        minimum: 1,
      },
      // `rewards`, plural, and NOT renamed to something that reads better for
      // a single payout: the officer's review screen finds the payable amounts
      // at creationData.rewards for every activity. A singular `reward` here
      // would leave rewardKeys empty, and approving would credit zero without
      // erroring -- a silent non-payment, which is the worst kind.
      rewards: {
        type: 'object',
        title: 'Reward',
        required: ['registration'],
        properties: {
          registration: {
            type: 'number',
            title: 'Reward for proof of registration (Rainbow Currency)',
            description: 'Paid once, after an officer accepts the registration proof.',
            default: 100000,
            minimum: 0,
          },
        },
      },
      registrationUrl: {
        type: 'string',
        title: 'Registration website',
        description: 'Where students register before uploading their proof.',
        default: 'https://terigreenolympiad.com/login',
      },
      // NO AGE RULE. A teacher registers on behalf of their school, so the
      // person filling this in is not the person the olympiad is for -- an age
      // check would be applied to the wrong human being. Asking a teacher for
      // their age to decide whether their pupils may enter is both meaningless
      // and, since it gates a benefit, discriminatory.
      eligibility: {
        type: 'object',
        title: 'Eligibility Rules',
        required: ['allowedDistricts'],
        properties: {
          allowedDistricts: {
            type: 'array',
            title: 'Allowed Districts',
            description: 'Districts whose schools may take part.',
            items: { type: 'string' },
            minItems: 1,
            meta: { requiresDistricts: true },
          },
        },
      },
    },
  },

  /**
   * What the TEACHER fills in to register their school.
   *
   * No age field: the registering teacher is not a participant, and their age
   * decides nothing. It was here because this schema started as a copy of the
   * tree drive's, where the person filling the form is the person doing the
   * activity. That assumption does not hold for a school.
   */
  participationSchema: {
    type: 'object',
    required: ['district', 'schoolName', 'teacherName'],
    properties: {
      district: {
        type: 'string',
        title: 'District',
        description: 'Which district is your school in?',
      },
      schoolName: {
        type: 'string',
        title: 'School Name',
        description: 'The full name of your school.',
      },
      teacherName: {
        type: 'string',
        title: 'Teacher in charge',
        description: 'Who is registering on behalf of the school?',
      },
      studentClass: {
        type: 'string',
        title: 'Classes taking part',
        description: 'Which classes are entering? Optional.',
      },
    },
  },

  /** What the student uploads as proof. One round. */
  submissionSchema: {
    type: 'object',
    required: ['photoUrl'],
    properties: {
      photoUrl: {
        type: 'string',
        title: 'Proof of Registration',
        description:
          'A screenshot or photo of your Green Olympiad registration confirmation.',
        meta: { requiresCamera: true },
      },
      registrationId: {
        type: 'string',
        title: 'Registration Number',
        description: 'The registration number shown on your confirmation, if you have it.',
      },
      // No latitude/longitude on purpose: a website registration has no place,
      // and collecting a child's location to verify one would be gratuitous.
    },
  },
};
