import { apiClient } from './client';
import { CreateEventDto, UpdateEventDto, EventResponseDto, PaginatedEventListResponseDto, PaginatedPublicEventListResponseDto, EventSearchQueryDto, PublicEventResponseDto, CreateEventParticipationDto, EventParticipationResponseDto, PaginatedMyActivitiesResponseDto, PaginatedEventParticipantsResponseDto, EventSubmissionThreadDto, CreateSubmissionRoundDto, UpdateSubmissionRoundDto, ReviewSubmissionDto } from '@repo/shared';

export const createEvent = async (data: CreateEventDto): Promise<EventResponseDto> => {
  const response = await apiClient.post<EventResponseDto>('/activities/events', data);
  return response.data;
};

export const getActiveEvents = async (query?: EventSearchQueryDto): Promise<PaginatedEventListResponseDto> => {
  const response = await apiClient.get<PaginatedEventListResponseDto>('/activities/events', {
    params: query
  });
  return response.data;
};

export const getPublicActiveEvents = async (query?: EventSearchQueryDto): Promise<PaginatedPublicEventListResponseDto> => {
  const response = await apiClient.get<PaginatedPublicEventListResponseDto>('/activities/events/public', {
    params: query
  });
  return response.data;
};

export const getEventById = async (eventId: string): Promise<EventResponseDto> => {
  const response = await apiClient.get<EventResponseDto>(`/activities/events/${eventId}`);
  return response.data;
};

export const getPublicEventById = async (eventId: string): Promise<PublicEventResponseDto> => {
  const response = await apiClient.get<PublicEventResponseDto>(`/activities/events/public/${eventId}`);
  return response.data;
};

export const participateInEvent = async (eventId: string, data: CreateEventParticipationDto): Promise<EventParticipationResponseDto> => {
  const response = await apiClient.post<EventParticipationResponseDto>(`/activities/events/public/${eventId}/participate`, data);
  return response.data;
};

export const updateEvent = async (eventId: string, data: UpdateEventDto): Promise<EventResponseDto> => {
  const response = await apiClient.patch<EventResponseDto>(`/activities/events/${eventId}`, data);
  return response.data;
};

export const deleteEvent = async (eventId: string): Promise<EventResponseDto> => {
  const response = await apiClient.delete<EventResponseDto>(`/activities/events/${eventId}`);
  return response.data;
};

export const getMyParticipations = async (query?: EventSearchQueryDto): Promise<PaginatedMyActivitiesResponseDto> => {
  const response = await apiClient.get<PaginatedMyActivitiesResponseDto>('/activities/participations/my', {
    params: query
  });
  return response.data;
};

export const getEventParticipants = async (eventId: string, query?: EventSearchQueryDto): Promise<PaginatedEventParticipantsResponseDto> => {
  const response = await apiClient.get<PaginatedEventParticipantsResponseDto>(`/activities/events/${eventId}/participants`, {
    params: query
  });
  return response.data;
};

export const getAllEventSubmissions = async (eventId: string, query?: EventSearchQueryDto): Promise<{ data: EventSubmissionThreadDto[], meta: any }> => {
  const response = await apiClient.get<{ data: EventSubmissionThreadDto[], meta: any }>(`/activities/events/${eventId}/submissions`, {
    params: query
  });
  return response.data;
};

export const getMySubmissions = async (
  participationId: string,
  accountId: string,
): Promise<{
  data: EventSubmissionThreadDto[];
  /** Which activity this participation belongs to. Null if it could not be resolved. */
  activity: { typeIdentifier: string; version: string; eventTitle: string } | null;
}> => {
  const response = await apiClient.get<{
    data: EventSubmissionThreadDto[];
    activity: { typeIdentifier: string; version: string; eventTitle: string } | null;
  }>(`/activities/participations/my/${participationId}/submissions`, {
    params: { accountId }
  });
  // Older servers do not send `activity`; null keeps the caller's fallback path.
  return { data: response.data.data, activity: response.data.activity ?? null };
};

export const createSubmissionThread = async (participationId: string, data: { accountId: string, name: string }): Promise<{ data: EventSubmissionThreadDto }> => {
  const response = await apiClient.post<{ data: EventSubmissionThreadDto }>(`/activities/participations/my/${participationId}/submissions`, data);
  return response.data;
};

export const submitActivityRound = async (participationId: string, threadId: string, data: CreateSubmissionRoundDto): Promise<{ data: EventSubmissionThreadDto }> => {
  const response = await apiClient.post<{ data: EventSubmissionThreadDto }>(`/activities/participations/my/${participationId}/submissions/${threadId}/rounds`, data);
  return response.data;
};

export const updateActivityRound = async (participationId: string, threadId: string, submissionId: string, data: UpdateSubmissionRoundDto): Promise<{ data: EventSubmissionThreadDto }> => {
  const response = await apiClient.patch<{ data: EventSubmissionThreadDto }>(`/activities/participations/my/${participationId}/submissions/${threadId}/rounds/${submissionId}`, data);
  return response.data;
};

export const getAdminSubmissions = async (participationId: string): Promise<{ data: { threads: EventSubmissionThreadDto[], event: any, activityVersion: any, user: any, tokens: any } }> => {
  const response = await apiClient.get<{ data: { threads: EventSubmissionThreadDto[], event: any, activityVersion: any, user: any, tokens: any } }>(`/activities/participations/${participationId}/submissions`);
  return response.data;
};

export const reviewActivityRound = async (participationId: string, threadId: string, submissionId: string, data: ReviewSubmissionDto): Promise<{ data: EventSubmissionThreadDto }> => {
  const response = await apiClient.patch<{ data: EventSubmissionThreadDto }>(`/activities/participations/${participationId}/submissions/${threadId}/rounds/${submissionId}/review`, data);
  return response.data;
};

export type DuplicateMatch = {
  round_id: string;
  submission_id: string;
  event_id: string;
  user_id: string;
  user_name: string;
  account_id: string;
  photo_url: string;
  created_at: string;
  /** Differing bits out of 64. Null means one side had no hash. */
  hash_distance: number | null;
  /** Null means one side had no location. */
  metres_apart: number | null;
  same_household: boolean;
};

export const getRoundDuplicates = async (
  roundId: string,
): Promise<{ data: { checked: boolean; matches: DuplicateMatch[] } }> => {
  const response = await apiClient.get(`/activities/submissions/rounds/${roundId}/duplicates`);
  return response.data;
};

export type TreeToken = {
  token_code: string;
  submission_id: string;
  event_id: string;
  event_title: string;
  batch_no: number;
  tree_no: number;
  /** ACTIVE | LAPSED | DEAD | PENDING -- see token_state in the database. */
  state: 'ACTIVE' | 'LAPSED' | 'DEAD' | 'PENDING';
  last_proof: string | null;
  expires_at: string | null;
};

export const getMyTokens = async (): Promise<{
  data: {
    tokens: TreeToken[];
    summary: Record<string, number>;
    windowDays: number;
    /** The real upkeep window. Minutes, because it can be short while testing. */
    windowMins?: number;
  };
}> => {
  const response = await apiClient.get('/activities/tokens/my');
  return response.data;
};
