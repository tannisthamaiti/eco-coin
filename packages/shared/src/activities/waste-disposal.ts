/**
 * Waste disposal: a photo of waste going somewhere proper, paid at once.
 *
 * The other activities wait for an officer. This one does not, because a
 * disposal happens in a moment, is worth a small sum, and a household asked to
 * wait a day for it will stop bothering. So its published approval rule is
 * automatic (see getApprovalRule in checks/index.ts): the round is approved and
 * paid the moment every check passes, and anything else goes to an officer.
 *
 * That decision drives the rest:
 *
 *   PHOTO AND LOCATION, BOTH REQUIRED, TAKEN TOGETHER. The app opens the camera
 *   only, never the gallery, and fetches the location as the photo is taken.
 *   With no officer looking first, an old or downloaded picture is the
 *   obvious way to be paid for nothing.
 *
 *   CURRENCY, NOT TOKENS. A disposal is done once and stays done. There is
 *   nothing to keep alive, so no token, and it never appears under "My trees".
 *
 *   MANY ROUNDS, CAPPED PER DAY. Each round is a separate disposal. The rule
 *   limits automatic approvals per household per day; past the limit, rounds
 *   still count, an officer just decides them.
 */

export const WasteDisposalActivityType = {
  typeIdentifier: 'WASTE_DISPOSAL',
  name: 'Waste Disposal',
  description:
    'Dispose of waste properly, photograph it at a bin or collection point, and receive Rainbow Currency straight away.',
};

export const WasteDisposalVersion0_1 = {
  typeIdentifier: WasteDisposalActivityType.typeIdentifier,
  version: '0.1',
  name: 'Waste Disposal v0.1',
  description:
    'A photo of waste disposed of properly, with its location. Checked immediately and paid when the checks pass.',

  /** What the organiser fills in when creating a waste disposal event. */
  creationSchema: {
    type: 'object',
    required: ['rewards', 'eligibility'],
    properties: {
      // `rewards`, plural, like every activity: the officer's review screen and
      // the automatic rule both read the amount from creationData.rewards.
      rewards: {
        type: 'object',
        title: 'Reward',
        required: ['disposal'],
        properties: {
          disposal: {
            type: 'number',
            title: 'Reward per disposal (Rainbow Currency)',
            description:
              'Paid for each verified disposal, straight away when the checks pass, or when an officer approves.',
            default: 100,
            minimum: 0,
          },
        },
      },
      eligibility: {
        type: 'object',
        title: 'Eligibility Rules',
        required: ['allowedDistricts'],
        properties: {
          allowedDistricts: {
            type: 'array',
            title: 'Allowed Districts',
            description: 'Districts whose households may take part.',
            items: { type: 'string' },
            minItems: 1,
            meta: { requiresDistricts: true },
          },
        },
      },
    },
  },

  /**
   * What a household fills in to join. Only the district: it is what the
   * event's eligibility rule is checked against, and with no officer approving
   * rounds it is the only place anyone decides who may take part.
   */
  participationSchema: {
    type: 'object',
    required: ['district'],
    properties: {
      district: {
        type: 'string',
        title: 'District',
        description: 'Which district do you live in?',
      },
    },
  },

  /** What a household sends for each disposal. */
  submissionSchema: {
    type: 'object',
    required: ['photoUrl', 'latitude', 'longitude'],
    properties: {
      photoUrl: {
        type: 'string',
        title: 'Photo',
        description: 'Waste going into a bin or to a collection point.',
        meta: { requiresCamera: true, cameraOnly: false },
      },
      photoSource: {
        type: 'string',
        title: 'How the photo was made',
        description: 'Taken in the app, or chosen from the phone.',
        enum: ['camera', 'uploaded'],
      },
      photoTakenAt: {
        type: 'string',
        title: 'When a chosen photo was taken',
        description: 'Read from the photo on the phone. Checked by the photo date check.',
      },
      latitude: {
        type: 'number',
        title: 'Latitude',
        meta: { requiresLocation: true },
      },
      longitude: {
        type: 'number',
        title: 'Longitude',
        meta: { requiresLocation: true },
      },
      notes: {
        type: 'string',
        title: 'Notes',
        description: 'What was disposed of. Optional.',
      },
    },
  },
};
