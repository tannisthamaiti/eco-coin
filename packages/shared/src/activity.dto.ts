import { z } from 'zod';

export const ActivityVersionDtoSchema = z.object({
  id: z.string().uuid(),
  version: z.string(),
  creationSchema: z.record(z.any()),
  participationSchema: z.record(z.any()),
});

export const ActivityTypeDtoSchema = z.object({
  id: z.string().uuid(),
  typeIdentifier: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  isActive: z.boolean(),
  versions: z.array(ActivityVersionDtoSchema),
});

export const GetActivitiesResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(ActivityTypeDtoSchema),
});

export const EventDtoSchema = z.object({
  id: z.string().uuid(),
  activityVersionId: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  creationData: z.record(z.any()),
  eligibilityRules: z.record(z.any()),
  isActive: z.boolean(),
  startDate: z.string(),
  endDate: z.string().nullable(),
  createdAt: z.string(),
});

/**
 * Rules that must hold whatever the activity's own schema says.
 *
 * An event is created from a JSON Schema the organiser fills in, and JSON
 * Schema can require a number but cannot say that one number must not exceed
 * another. So `minAge: 20, maxAge: 6` saved cleanly, and then excluded every
 * human being -- while telling each applicant that THEY were the wrong age.
 * A rule nobody can satisfy is caught here, once, rather than by each person
 * who fails it.
 *
 * Checked on the way in, because an event with an impossible rule is not a
 * data-entry slip to be tolerated: it silently closes a drive.
 */
function checkCrossFieldRules(
  data: { creationData?: Record<string, any>; eligibilityRules?: Record<string, any> },
  ctx: z.RefinementCtx,
) {
  // BOTH fields, and both shapes within them. This guard originally read only
  // creationData.eligibility, and the events that actually exist keep their
  // rules in eligibilityRules -- so it inspected an empty object and passed
  // everything, which is how "ages 20 to 6" was saved in the first place. A
  // validator looking in the wrong place is worse than none: it reports clean.
  const candidates = [
    data.creationData?.eligibility,
    data.creationData,
    data.eligibilityRules?.eligibility,
    data.eligibilityRules,
  ];

  for (const [i, eligibility] of candidates.entries()) {
    if (!eligibility || typeof eligibility !== 'object') continue;

    const { minAge, maxAge } = eligibility as Record<string, any>;
    if (typeof minAge === 'number' && typeof maxAge === 'number' && minAge > maxAge) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: i < 2 ? ['creationData', 'eligibility', 'maxAge']
                    : ['eligibilityRules', 'eligibility', 'maxAge'],
        message:
          `Maximum age (${maxAge}) cannot be below minimum age (${minAge}) -- ` +
          `nobody would be able to join.`,
      });
      return; // One complaint, not four, for the same mistake.
    }
  }
}

export const CreateEventDtoSchema = z.object({
  activityVersionId: z.string().uuid(),
  title: z.string().min(1, "Title is required"),
  description: z.string().min(1, "Description is required"),
  creationData: z.record(z.any()),
  eligibilityRules: z.record(z.any()),
  startDate: z.string().optional(),
  endDate: z.string().nullable().optional(),
}).superRefine(checkCrossFieldRules);

// .partial() is not available on a refined schema, so the shape is partialled
// first and the same rules re-applied -- an edit must not be a way round them.
export const UpdateEventDtoSchema = z
  .object({
    activityVersionId: z.string().uuid(),
    title: z.string().min(1, "Title is required"),
    description: z.string().min(1, "Description is required"),
    creationData: z.record(z.any()),
    eligibilityRules: z.record(z.any()),
    startDate: z.string().optional(),
    endDate: z.string().nullable().optional(),
  })
  .partial()
  .superRefine(checkCrossFieldRules);

export const EventResponseSchema = z.object({
  success: z.boolean(),
  data: EventDtoSchema,
});

export const PublicEventDtoSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  startDate: z.string(),
  endDate: z.string().nullable(),
  createdAt: z.string(),
  participationSchema: z.record(z.any()).optional(),
  activityTypeIdentifier: z.string().optional(),
});
export type PublicEventDto = z.infer<typeof PublicEventDtoSchema>;

export const CreateEventParticipationDtoSchema = z.object({
  accountId: z.string(),
  participationData: z.record(z.any()),
});
export type CreateEventParticipationDto = z.infer<typeof CreateEventParticipationDtoSchema>;

export const EventParticipationResponseSchema = z.object({
  success: z.boolean(),
  data: z.object({
    id: z.string().uuid(),
    eventId: z.string().uuid(),
    accountId: z.string(),
    participationData: z.record(z.any()),
    joinedAt: z.string()
  })
});
export type EventParticipationResponseDto = z.infer<typeof EventParticipationResponseSchema>;

export const EventListResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(EventDtoSchema),
});

export const PublicEventResponseSchema = z.object({
  success: z.boolean(),
  data: PublicEventDtoSchema,
});

export type ActivityVersionDto = z.infer<typeof ActivityVersionDtoSchema>;
export type ActivityTypeDto = z.infer<typeof ActivityTypeDtoSchema>;
export type GetActivitiesResponseDto = z.infer<typeof GetActivitiesResponseSchema>;
export type EventDto = z.infer<typeof EventDtoSchema>;
export type CreateEventDto = z.infer<typeof CreateEventDtoSchema>;
export type UpdateEventDto = z.infer<typeof UpdateEventDtoSchema>;
export type EventResponseDto = z.infer<typeof EventResponseSchema>;
export type EventListResponseDto = z.infer<typeof EventListResponseSchema>;
export type PublicEventResponseDto = z.infer<typeof PublicEventResponseSchema>;

export const ActivitySearchQuerySchema = z.object({ search: z.string().optional() });
export type ActivitySearchQueryDto = z.infer<typeof ActivitySearchQuerySchema>;

export const EventSearchQuerySchema = z.object({ 
  search: z.string().optional(),
  page: z.coerce.number().optional().default(1),
  limit: z.coerce.number().optional().default(10),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  accountId: z.string().optional()
});
export type EventSearchQueryDto = z.input<typeof EventSearchQuerySchema>;

export const PaginatedEventListResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(EventDtoSchema),
  meta: z.object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  }),
});
export type PaginatedEventListResponseDto = z.infer<typeof PaginatedEventListResponseSchema>;

export const PaginatedPublicEventListResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(PublicEventDtoSchema),
  meta: z.object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  }),
});
export type PaginatedPublicEventListResponseDto = z.infer<typeof PaginatedPublicEventListResponseSchema>;

// User's My Activities
export const MyActivityDtoSchema = z.object({
  participationId: z.string().uuid(),
  eventId: z.string().uuid(),
  eventTitle: z.string(),
  activityTypeIdentifier: z.string(),
  joinedAt: z.string(),
});
export type MyActivityDto = z.infer<typeof MyActivityDtoSchema>;

export const PaginatedMyActivitiesResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(MyActivityDtoSchema),
  meta: z.object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  }),
});
export type PaginatedMyActivitiesResponseDto = z.infer<typeof PaginatedMyActivitiesResponseSchema>;

// Admin's Event Participants
export const EventParticipantDtoSchema = z.object({
  participationId: z.string().uuid(),
  userId: z.string().uuid(),
  userName: z.string(),
  userPhone: z.string(),
  participationData: z.record(z.any()),
  joinedAt: z.string(),
});
export type EventParticipantDto = z.infer<typeof EventParticipantDtoSchema>;

export const PaginatedEventParticipantsResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(EventParticipantDtoSchema),
  meta: z.object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  }),
});
export type PaginatedEventParticipantsResponseDto = z.infer<typeof PaginatedEventParticipantsResponseSchema>;

export const SubmissionRoundSchema = z.object({
  id: z.string().uuid(),
  submittedAt: z.string(),
  data: z.record(z.any()),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  verifierResponse: z.record(z.any()).optional()
});
export type SubmissionRoundDto = z.infer<typeof SubmissionRoundSchema>;

export const EventSubmissionThreadSchema = z.object({
  id: z.string().uuid(),
  participationId: z.string().uuid(),
  name: z.string(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  history: z.array(SubmissionRoundSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  user: z.any().optional()
});
export type EventSubmissionThreadDto = z.infer<typeof EventSubmissionThreadSchema>;

export const CreateSubmissionThreadSchema = z.object({
  accountId: z.string(),
  name: z.string().min(1).max(255)
});
export type CreateSubmissionThreadDto = z.infer<typeof CreateSubmissionThreadSchema>;

export const CreateSubmissionRoundSchema = z.object({
  accountId: z.string(),
  data: z.record(z.any())
});
export type CreateSubmissionRoundDto = z.infer<typeof CreateSubmissionRoundSchema>;

export const UpdateSubmissionRoundSchema = z.object({
  accountId: z.string(),
  data: z.record(z.any())
});
export type UpdateSubmissionRoundDto = z.infer<typeof UpdateSubmissionRoundSchema>;

/**
 * Why a round was refused.
 *
 * A closed list, not free text: a reason that cannot be counted cannot be
 * reported on, and one that varies by officer cannot be learned from. 'OTHER'
 * exists so the list does not have to grow every time something unusual
 * happens -- the note carries the detail.
 */
export const REVIEW_REASONS = [
  'NOT_A_TREE',      // the photo is not of a plant at all
  'WRONG_TREE',      // a tree, but not the one this token is for
  'DEAD_OR_DYING',   // present, but not alive
  'PHOTO_UNCLEAR',   // too dark, blurred or close to judge
  'WRONG_LOCATION',  // coordinates do not match the claim
  'DUPLICATE',       // already submitted, by this household or another
  // Green Olympiad. The tree reasons above do not fit a registration
  // screenshot -- an officer refusing one had only "Not a tree" or "Something
  // else" to pick from, which records nothing anybody can act on later.
  'NOT_A_REGISTRATION',  // the image is not a registration confirmation
  'REGISTRATION_UNREADABLE', // it is one, but the details cannot be read
  'DETAILS_MISMATCH',    // the name or school does not match the participant
  // Waste disposal. Only reached when a round was not approved automatically.
  'NOT_WASTE_DISPOSAL',  // the photo does not show waste being disposed of
  'OTHER',
] as const;

export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** For the officer choosing one. Terse on purpose -- they have the photo open. */
export const REVIEW_REASON_LABELS: Record<ReviewReason, string> = {
  NOT_A_TREE:     'Not a tree',
  WRONG_TREE:     'A different tree',
  DEAD_OR_DYING:  'Dead or dying',
  PHOTO_UNCLEAR:  'Photo unclear',
  WRONG_LOCATION: 'Wrong location',
  DUPLICATE:      'Already submitted',
  NOT_A_REGISTRATION:      'Not a registration',
  REGISTRATION_UNREADABLE: 'Cannot read the details',
  DETAILS_MISMATCH:        'Details do not match',
  NOT_WASTE_DISPOSAL:      'Not a waste disposal',
  OTHER:          'Something else',
};

/**
 * Which reasons an officer may pick, by activity.
 *
 * Offering "Not a tree" when reviewing an olympiad registration is not merely
 * untidy -- an officer picks the nearest thing, and the stored reason then
 * describes something that never happened. The counts built on these become
 * fiction.
 */
export const REVIEW_REASONS_BY_ACTIVITY: Record<string, readonly ReviewReason[]> = {
  TREE_PLANTATION: [
    'NOT_A_TREE', 'WRONG_TREE', 'DEAD_OR_DYING',
    'PHOTO_UNCLEAR', 'WRONG_LOCATION', 'DUPLICATE', 'OTHER',
  ],
  GREEN_OLYMPIAD: [
    'NOT_A_REGISTRATION', 'REGISTRATION_UNREADABLE', 'DETAILS_MISMATCH',
    'PHOTO_UNCLEAR', 'DUPLICATE', 'OTHER',
  ],
  WASTE_DISPOSAL: [
    'NOT_WASTE_DISPOSAL', 'PHOTO_UNCLEAR', 'WRONG_LOCATION', 'DUPLICATE', 'OTHER',
  ],
};

/** The list for an activity, falling back to everything for an unknown one. */
export function reviewReasonsFor(typeIdentifier?: string): readonly ReviewReason[] {
  return (typeIdentifier && REVIEW_REASONS_BY_ACTIVITY[typeIdentifier]) || REVIEW_REASONS;
}

/**
 * What the HOUSEHOLD is told, which is not what the officer picked.
 *
 * "Not a tree" is a label for someone holding the photo and the decision. To
 * the person refused it is a verdict with no next step, and the reason was
 * previously never shown to them at all -- a rejection arrived as a red icon
 * and nothing else. Each entry says what was wrong and what to do about it,
 * because a household that cannot tell whether to re-photograph or give up
 * will do neither.
 *
 * Plain words on purpose: these are read on a phone, often by someone for whom
 * English is a second or third language.
 */
export const REVIEW_REASON_FOR_HOUSEHOLD: Record<ReviewReason, string> = {
  NOT_A_TREE:
    'The photo did not show a tree. Please send a photo of the tree you planted.',
  WRONG_TREE:
    'This looked like a different tree from the one this token is for. Please send a photo of the same tree.',
  DEAD_OR_DYING:
    'The tree did not look alive. If it has recovered, send a new photo. If it has died, tell your officer.',
  PHOTO_UNCLEAR:
    'The photo was too dark or blurred to check. Please send a clearer one, taken in daylight.',
  WRONG_LOCATION:
    'The location did not match where the tree was planted. Please take the photo at the tree.',
  DUPLICATE:
    'This photo had already been sent before. Please take a new photo of the tree today.',
  NOT_A_REGISTRATION:
    'This did not look like a Green Olympiad registration confirmation. Please send the confirmation screen.',
  REGISTRATION_UNREADABLE:
    'The registration details could not be read. Please send a clearer screenshot showing the full page.',
  DETAILS_MISMATCH:
    'The name or school on the registration did not match your details. Please check and send again.',
  NOT_WASTE_DISPOSAL:
    'The photo did not show waste going into a bin or to a collection point. Please take a photo while you dispose of it.',
  OTHER:
    'Your officer has explained the problem in the note below.',
};

export const ReviewSubmissionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  // Required on a rejection. Refusing a household's claim without recording
  // why is what makes the decision unreviewable later -- by an auditor, by the
  // household appealing it, or by anyone measuring which failures are common.
  reason: z.enum(REVIEW_REASONS).optional(),
  note: z.string().max(500).optional(),
  verifierResponse: z.record(z.any()).optional()
}).refine((d) => d.status !== 'REJECTED' || !!d.reason, {
  message: 'A reason is required when rejecting a submission',
  path: ['reason'],
});
export type ReviewSubmissionDto = z.infer<typeof ReviewSubmissionSchema>;
