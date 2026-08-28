import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import * as voteApi from '../api/vote.api';
import { CreatePollDto, CastVoteDto } from '@repo/shared';

export const useVoteMechanisms = () => {
  return useQuery({
    queryKey: ['voteMechanisms'],
    queryFn: voteApi.getMechanisms,
  });
};

export const usePolls = (filters: any) => {
  return useInfiniteQuery({
    queryKey: ['polls', filters],
    queryFn: async ({ pageParam = 1 }) => {
      return voteApi.getPolls({ ...filters, page: pageParam, limit: 10 });
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage: any) => {
      const { page, totalPages } = lastPage.meta;
      return page < totalPages ? page + 1 : undefined;
    },
  });
};

export const usePoll = (id: string) => {
  return useQuery({
    queryKey: ['poll', id],
    queryFn: () => voteApi.getPoll(id),
    enabled: !!id,
    refetchOnMount: 'always',
    refetchInterval: (query: any) => {
      return query.state?.data?.status === 'COUNTING' ? 1000 : false;
    },
  });
};

export const useCreatePoll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePollDto) => voteApi.createPoll(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['polls'] });
    },
  });
};

export const useCastVote = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ pollId, payload }: { pollId: string; payload: CastVoteDto }) => 
      voteApi.castVote(pollId, payload),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['polls'] });
      queryClient.invalidateQueries({ queryKey: ['poll', variables.pollId] });
    },
  });
};

export const useClosePoll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pollId: string) => voteApi.closePoll(pollId),
    onSuccess: (_, pollId) => {
      queryClient.invalidateQueries({ queryKey: ['polls'] });
      queryClient.invalidateQueries({ queryKey: ['poll', pollId] });
    },
  });
};

export const useActivatePoll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pollId: string) => voteApi.activatePoll(pollId),
    onSuccess: (_, pollId) => {
      queryClient.invalidateQueries({ queryKey: ['polls'] });
      queryClient.invalidateQueries({ queryKey: ['poll', pollId] });
    },
  });
};
