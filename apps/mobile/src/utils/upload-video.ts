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

type SupabasePlan = { provider: 'supabase'; uploadUrl: string; publicUrl: string };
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
 * overwrite another's. Two ways:
 *
 *   IN PARTS, to Cloudflare R2, when the server has R2 set up. The file is sent
 *   in 10 MB parts; a part that fails is retried on its own, so a dropped
 *   connection near the end of a large gallery video does not restart it.
 *
 *   IN ONE PUT, to Supabase Storage, otherwise. uploadAsync streams the file
 *   from disk.
 *
 * WHY NOT fetch FOR THE SINGLE PUT. Expo SDK 57 replaces the global fetch with
 * its own, and both obvious ways of sending a whole file through it fail
 * against the video bucket, which only accepts video types:
 *
 *   Blob body       expo fetch overwrites Content-Type with the Blob's own type.
 *                   A Blob read from a local file has an empty type, so Storage
 *                   received application/octet-stream and refused it (415).
 *   FormData part   expo fetch rejects React Native's { uri, name, type } file
 *                   part outright: "Unsupported FormDataPart implementation".
 *                   See expo/src/winter/fetch/convertFormData.ts.
 *
 * A part is different: it is raw bytes with no type to check, sent as a
 * Uint8Array, which expo fetch passes through unchanged, as the photo upload
 * already does.
 */
export const uploadSubmissionVideo = async (
  fileUri: string,
  onProgress?: (fraction: number) => void,
): Promise<string> => {
  const guessed = fileUri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = guessed in VIDEO_TYPES ? guessed : 'mp4';

  const info = await FileSystem.getInfoAsync(fileUri);
  const bytes = info.exists ? info.size : 0;
  if (!bytes) throw new Error('The video file could not be read on this phone.');

  const res = await apiClient.post('/upload/video/start', { ext, bytes });
  const plan = res.data.data as SupabasePlan | PartsPlan;

  if (plan.provider === 'r2') {
    return uploadInParts(fileUri, bytes, plan, onProgress);
  }

  const result = await FileSystem.uploadAsync(plan.uploadUrl, fileUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'content-type': VIDEO_TYPES[ext]! },
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Video upload failed (${result.status}): ${result.body}`);
  }
  onProgress?.(1);
  return plan.publicUrl;
};

async function uploadInParts(
  fileUri: string,
  bytes: number,
  plan: PartsPlan,
  onProgress?: (fraction: number) => void,
): Promise<string> {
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

    const done = await apiClient.post('/upload/video/complete', {
      key: plan.key,
      uploadId: plan.uploadId,
      parts: sent,
    });
    return done.data.data.publicUrl as string;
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
    try {
      const res = await fetch(url, { method: 'PUT', body: body as unknown as BodyInit });
      if (!res.ok) throw new Error(`Video upload failed on a part (${res.status}).`);
      // The storage names each stored part by its ETag; joining the parts
      // needs every one of them back.
      const etag = res.headers.get('etag');
      if (!etag) throw new Error('Video upload failed: the storage did not confirm a part.');
      return etag;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}
