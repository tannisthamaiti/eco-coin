import * as FileSystem from 'expo-file-system/legacy';
import { apiClient } from '../api/client';
import { base64ToBytes } from './upload';

const VIDEO_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
};

/** Tries per part before the whole upload is given up. */
const PART_ATTEMPTS = 3;

/**
 * How long one 5 MB part may take before it is given up and tried again.
 * A stalled connection otherwise leaves the household staring at a progress
 * figure that never moves, with nothing to do but close the app.
 */
const PART_TIMEOUT_MS = 120_000;

/** Joining the parts is one small request; it should answer quickly. */
const COMPLETE_TIMEOUT_MS = 30_000;

type PartsPlan = {
  provider: 'r2';
  key: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string }[];
  publicUrl: string;
};

/**
 * Uploads a video and returns its public URL. Reusable: it knows nothing about
 * trees, so any form that records or picks a video calls this.
 *
 * The API decides where the video goes and names it, so one user cannot
 * overwrite another's, and signs an address for every 10 MB part. The file
 * goes straight from the phone to Cloudflare R2 and never through our server.
 * A part that fails is retried on its own, so a dropped connection near the
 * end of a large gallery video does not start it again.
 *
 * R2 ONLY. There is no second place to put a video. When the server answers
 * that video storage is not set up, the household is told, rather than the
 * video going somewhere the rest of the system does not read.
 *
 * WHY RAW BYTES PER PART. Expo SDK 57 replaces the global fetch with its own,
 * and it mangles whole-file bodies: a Blob's empty type becomes
 * application/octet-stream, and a React Native { uri, name, type } part is
 * rejected outright ("Unsupported FormDataPart implementation", see
 * expo/src/winter/fetch/convertFormData.ts). A part is raw bytes in a
 * Uint8Array, which expo fetch passes through unchanged, as the photo upload
 * already does.
 */
export const uploadSubmissionVideo = async (
  fileUri: string,
  onProgress?: (fraction: number) => void,
): Promise<string> => (await uploadVideo(fileUri, onProgress)).publicUrl;

/**
 * The same upload, returning the storage key as well. Callers that hand the
 * video to a server-side check (the recitation) send the key, which the API can
 * verify belongs to the user; a public URL proves nothing about who uploaded it.
 */
export const uploadVideo = async (
  fileUri: string,
  onProgress?: (fraction: number) => void,
): Promise<{ key: string; publicUrl: string }> => {
  const guessed = fileUri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = guessed in VIDEO_TYPES ? guessed : 'mp4';

  const info = await FileSystem.getInfoAsync(fileUri);
  const bytes = info.exists ? info.size : 0;
  if (!bytes) throw new Error('The video file could not be read on this phone.');

  let plan: PartsPlan;
  try {
    const res = await apiClient.post('/upload/video/start', { ext, bytes });
    plan = res.data.data as PartsPlan;
  } catch (err: any) {
    // The server says why in plain words, for instance that video storage is
    // not set up or that the file is too large. Showing "status code 503"
    // instead would leave the household with nothing to act on.
    const said = err?.response?.data?.message;
    throw new Error(said || 'The video could not be sent. Please try again.');
  }
  if (plan?.provider !== 'r2' || !Array.isArray(plan.parts)) {
    throw new Error('Videos cannot be uploaded yet: the server has no video storage set up.');
  }

  return uploadInParts(fileUri, bytes, plan, onProgress);
};

async function uploadInParts(
  fileUri: string,
  bytes: number,
  plan: PartsPlan,
  onProgress?: (fraction: number) => void,
): Promise<{ key: string; publicUrl: string }> {
  const sent: { partNumber: number; etag: string }[] = [];
  try {
    // One part at a time. Parallel parts would each hold 10 MB in memory on a
    // low-end phone and compete for the same slow connection.
    for (const part of plan.parts) {
      const position = (part.partNumber - 1) * plan.partSize;
      const length = Math.min(plan.partSize, bytes - position);
      if (length <= 0) break;

      // Legacy readAsStringAsync reads a byte range only as base64.
      const chunk = await FileSystem.readAsStringAsync(fileUri, {
        encoding: FileSystem.EncodingType.Base64,
        position,
        length,
      });
      const etag = await putPart(part.url, base64ToBytes(chunk));
      sent.push({ partNumber: part.partNumber, etag });
      onProgress?.(sent.length / plan.parts.length);
    }

    // Retried like a part. Every part is already stored by now, so losing the
    // connection on this one request would otherwise throw away the whole
    // upload, which is exactly what happened on the first real attempt.
    let lastError: unknown;
    for (let attempt = 1; attempt <= PART_ATTEMPTS; attempt++) {
      try {
        const done = await apiClient.post(
          '/upload/video/complete',
          { key: plan.key, uploadId: plan.uploadId, parts: sent },
          { timeout: COMPLETE_TIMEOUT_MS },
        );
        return { key: plan.key, publicUrl: done.data.data.publicUrl as string };
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  } catch (err) {
    // Frees the parts already stored. Not awaited: the household should see the
    // error now, and a lifecycle rule on the bucket catches anything left.
    apiClient.post('/upload/video/abort', { key: plan.key, uploadId: plan.uploadId }).catch(() => undefined);
    throw err;
  }
}

async function putPart(url: string, body: Uint8Array): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= PART_ATTEMPTS; attempt++) {
    // A new controller per try: an aborted one stays aborted.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PART_TIMEOUT_MS);
    try {
      const res = await fetch(url, { method: 'PUT', body: body as unknown as BodyInit, signal: controller.signal });
      if (!res.ok) throw new Error(`Video upload failed on a part (${res.status}).`);
      // The storage names each stored part by its ETag; joining the parts
      // needs every one of them back.
      const etag = res.headers.get('etag');
      if (!etag) throw new Error('Video upload failed: the storage did not confirm a part.');
      return etag;
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}
