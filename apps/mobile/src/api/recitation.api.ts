import { apiClient } from './client';
import type { RecitationAttemptDto, ReviewRecitationDto, SubmitRecitationDto } from '@repo/shared';

export type RecitationQueueItem = RecitationAttemptDto & {
  accountId: string;
  clipUrls: Record<string, string | null>;
};

export const recitationApi = {
  /** The open attempt, or a new one with a fresh random sample of stanzas. */
  start: async (): Promise<RecitationAttemptDto> => (await apiClient.post('/recitations/start')).data.data,

  submit: async (id: string, data: SubmitRecitationDto): Promise<RecitationAttemptDto> =>
    (await apiClient.post(`/recitations/${id}/submit`, data)).data.data,

  mine: async (): Promise<RecitationAttemptDto[]> => (await apiClient.get('/recitations/mine')).data.data,

  // Officers
  queue: async (status?: string): Promise<RecitationQueueItem[]> =>
    (await apiClient.get('/recitations/admin/queue', { params: status ? { status } : undefined })).data.data,

  review: async (id: string, data: ReviewRecitationDto): Promise<RecitationAttemptDto> =>
    (await apiClient.patch(`/recitations/admin/${id}/review`, data)).data.data,
};
