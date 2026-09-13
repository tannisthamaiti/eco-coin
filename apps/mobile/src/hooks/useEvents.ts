import { useMutation, useQuery, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { createEvent, getActiveEvents, getEventById, updateEvent, deleteEvent, getPublicActiveEvents, getPublicEventById, participateInEvent, getMyParticipations, getEventParticipants, getMySubmissions, createSubmissionThread, submitActivityRound, updateActivityRound, getAdminSubmissions, reviewActivityRound, getAllEventSubmissions, getRoundChecks, getMyTokens } from '../api/event.api';
import { CreateEventDto, UpdateEventDto, EventSearchQueryDto, CreateEventParticipationDto, CreateSubmissionThreadDto, CreateSubmissionRoundDto, UpdateSubmissionRoundDto, ReviewSubmissionDto } from '@repo/shared';
import { useProfileStore } from '../store/profileStore';

export const eventKeys = {
  all: ['events'] as const,
  active: (query?: EventSearchQueryDto) => [...eventKeys.all, 'active', query] as const,
  publicActive: (query?: EventSearchQueryDto) => [...eventKeys.all, 'publicActive', query] as const,
  detail: (id: string) => [...eventKeys.all, 'detail', id] as const,
  publicDetail: (id: string) => [...eventKeys.all, 'publicDetail', id] as const,
  // Prefix key, for invalidating every myParticipations query whatever its
  // filters. Invalidating with myParticipations() instead passes `undefined`
  // as the third element, which does not prefix-match a key holding a real
  // query object -- so the refetch silently never happened.
  myParticipationsRoot: () => [...eventKeys.all, 'myParticipations'] as const,
  myParticipations: (query?: EventSearchQueryDto) => [...eventKeys.all, 'myParticipations', query] as const,
  eventParticipants: (id: string, query?: EventSearchQueryDto) => [...eventKeys.all, 'participants', id, query] as const,
  mySubmissions: (participationId: string, accountId: string) => [...eventKeys.all, 'mySubmissions', participationId, accountId] as const,
  adminSubmissions: (participationId: string) => [...eventKeys.all, 'adminSubmissions', participationId] as const,
  roundChecks: (roundId: string) => [...eventKeys.all, 'roundChecks', roundId] as const,
  myTokens: () => [...eventKeys.all, 'myTokens'] as const,
  allEventSubmissions: (eventId: string, query?: EventSearchQueryDto) => [...eventKeys.all, 'allEventSubmissions', eventId, query] as const,
};

export function useActiveEvents(query?: EventSearchQueryDto) {
  return useQuery({
    queryKey: eventKeys.active(query),
    queryFn: () => getActiveEvents(query),
  });
}

export function usePublicActiveEvents(query?: EventSearchQueryDto) {
  return useQuery({
    queryKey: eventKeys.publicActive(query),
    queryFn: () => getPublicActiveEvents(query),
  });
}

export function useEventDetail(eventId: string) {
  return useQuery({
    queryKey: eventKeys.detail(eventId),
    queryFn: () => getEventById(eventId),
    enabled: !!eventId,
  });
}

export function usePublicEventDetail(eventId: string) {
  return useQuery({
    queryKey: eventKeys.publicDetail(eventId),
    queryFn: () => getPublicEventById(eventId),
    enabled: !!eventId,
  });
}

export function useCreateEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateEventDto) => createEvent(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.all });
    },
  });
}

export function useUpdateEvent(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: UpdateEventDto) => updateEvent(eventId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.detail(eventId) });
      queryClient.invalidateQueries({ queryKey: eventKeys.all });
    },
  });
}

export function useDeleteEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => deleteEvent(eventId),
    onSuccess: (_, deletedId) => {
      queryClient.invalidateQueries({ queryKey: eventKeys.detail(deletedId) });
      queryClient.invalidateQueries({ queryKey: eventKeys.all });
    },
  });
}

export function useParticipateInEvent(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateEventParticipationDto) => participateInEvent(eventId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.publicDetail(eventId) });
      queryClient.invalidateQueries({ queryKey: eventKeys.myParticipationsRoot() });
    },
  });
}

export function useMyParticipations(query?: EventSearchQueryDto) {
  const { activeProfileId } = useProfileStore();
  const enhancedQuery = { ...query, accountId: activeProfileId! };

  return useQuery({
    queryKey: eventKeys.myParticipations(enhancedQuery),
    queryFn: () => getMyParticipations(enhancedQuery),
    enabled: !!activeProfileId,
  });
}

export function useEventParticipants(eventId: string, query?: EventSearchQueryDto) {
  return useQuery({
    queryKey: eventKeys.eventParticipants(eventId, query),
    queryFn: () => getEventParticipants(eventId, query),
    enabled: !!eventId,
  });
}

export function useMySubmissions(participationId: string) {
  const { activeProfileId } = useProfileStore();

  return useQuery({
    queryKey: eventKeys.mySubmissions(participationId, activeProfileId || ''),
    queryFn: () => getMySubmissions(participationId, activeProfileId!),
    enabled: !!activeProfileId && !!participationId,
  });
}

export function useCreateSubmissionThread(participationId: string) {
  const queryClient = useQueryClient();
  const { activeProfileId } = useProfileStore();

  return useMutation({
    mutationFn: (name: string) => createSubmissionThread(participationId, { accountId: activeProfileId!, name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.mySubmissions(participationId, activeProfileId || '') });
    },
  });
}

export function useSubmitActivityRound(participationId: string, threadId: string) {
  const queryClient = useQueryClient();
  const { activeProfileId } = useProfileStore();

  return useMutation({
    mutationFn: (data: Record<string, any>) => submitActivityRound(participationId, threadId, { accountId: activeProfileId!, data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.mySubmissions(participationId, activeProfileId || '') });
      // An automatically approved round pays in the same request, so the
      // balance and the bell must not keep showing the old amount.
      queryClient.invalidateQueries({ queryKey: ['my-balance'] });
      queryClient.invalidateQueries({ queryKey: ['my-transactions'] });
    },
  });
}

export function useUpdateActivityRound(participationId: string, threadId: string) {
  const queryClient = useQueryClient();
  const { activeProfileId } = useProfileStore();

  return useMutation({
    mutationFn: ({ submissionId, data }: { submissionId: string, data: Record<string, any> }) => updateActivityRound(participationId, threadId, submissionId, { accountId: activeProfileId!, data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.mySubmissions(participationId, activeProfileId || '') });
    },
  });
}

export function useAdminSubmissions(participationId: string) {
  return useQuery({
    queryKey: eventKeys.adminSubmissions(participationId),
    queryFn: () => getAdminSubmissions(participationId),
    enabled: !!participationId,
  });
}

export function useReviewActivityRound(participationId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ threadId, submissionId, data }: { threadId: string, submissionId: string, data: ReviewSubmissionDto }) => reviewActivityRound(participationId, threadId, submissionId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: eventKeys.adminSubmissions(participationId) });
      queryClient.invalidateQueries({ queryKey: [...eventKeys.all, 'allEventSubmissions'] }); // roughly invalidating all
    },
  });
}

export function useInfiniteAllEventSubmissions(eventId: string, search?: string) {
  return useInfiniteQuery({
    queryKey: eventKeys.allEventSubmissions(eventId, { search }),
    queryFn: ({ pageParam = 1 }) => getAllEventSubmissions(eventId, { page: pageParam, limit: 10, search }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage.meta) return undefined;
      const { page, totalPages } = lastPage.meta;
      if (page < totalPages) return page + 1;
      return undefined;
    },
    enabled: !!eventId,
  });
}

/**
 * What the verification checks found for a round, for the reviewer.
 *
 * Checks run in the background after a submission, and measuring a video or
 * asking a model can take longer than one request should wait. The server then
 * answers with what it has, marked `running`, and a check waiting on the photo
 * hash says so with `transient`. Either way this polls every five seconds
 * until nothing is waiting.
 */
export function useRoundChecks(roundId: string, enabled = true) {
  return useQuery({
    queryKey: eventKeys.roundChecks(roundId),
    queryFn: () => getRoundChecks(roundId),
    enabled: enabled && !!roundId,
    staleTime: 15_000,
    refetchInterval: (query) => {
      const report = query.state.data?.data;
      const waiting =
        report?.running === true ||
        report?.checks.some((c) => (c.finding?.data as any)?.transient === true);
      return waiting ? 5_000 : false;
    },
  });
}

/**
 * The household's tree tokens.
 *
 * State is computed server-side from the last approved photo, so it is correct
 * the moment it is read -- there is no stored flag to go stale between a
 * token lapsing and something noticing.
 */
export function useMyTokens(enabled = true) {
  return useQuery({
    queryKey: eventKeys.myTokens(),
    queryFn: getMyTokens,
    enabled,
    staleTime: 60_000,
  });
}
