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

export const CreateEventDtoSchema = z.object({
  activityVersionId: z.string().uuid(),
  title: z.string().min(1, "Title is required"),
  description: z.string().min(1, "Description is required"),
  creationData: z.record(z.any()),
  eligibilityRules: z.record(z.any()),
  startDate: z.string().optional(),
  endDate: z.string().nullable().optional(),
});

export const UpdateEventDtoSchema = CreateEventDtoSchema.partial();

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
  'OTHER',
] as const;

export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const REVIEW_REASON_LABELS: Record<ReviewReason, string> = {
  NOT_A_TREE:     'Not a tree',
  WRONG_TREE:     'A different tree',
  DEAD_OR_DYING:  'Dead or dying',
  PHOTO_UNCLEAR:  'Photo unclear',
  WRONG_LOCATION: 'Wrong location',
  DUPLICATE:      'Already submitted',
  OTHER:          'Something else',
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
