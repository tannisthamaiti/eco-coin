import { apiClient } from './client';
import { CreatePollDto, CastVoteDto } from '@repo/shared';

export const getMechanisms = async () => {
  const { data } = await apiClient.get('/votes/mechanisms');
  return data.data;
};

export const createPoll = async (payload: CreatePollDto) => {
  const { data } = await apiClient.post('/votes/polls', payload);
  return data.data;
};

export const getPolls = async (params: any) => {
  const { data } = await apiClient.get('/votes/polls', { params });
  return data;
};

export const getPoll = async (id: string) => {
  const { data } = await apiClient.get(`/votes/polls/${id}`);
  return data.data;
};

export const castVote = async (pollId: string, payload: CastVoteDto) => {
  const { data } = await apiClient.post(`/votes/polls/${pollId}/vote`, payload);
  return data.data;
};

export const closePoll = async (pollId: string) => {
  const { data } = await apiClient.post(`/votes/polls/${pollId}/close`);
  return data.data;
};

export const activatePoll = async (pollId: string) => {
  const { data } = await apiClient.post(`/votes/polls/${pollId}/activate`);
  return data.data;
};
