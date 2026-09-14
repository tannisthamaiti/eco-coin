import * as FileSystem from 'expo-file-system/legacy';
import { apiClient } from '../api/client';

const VIDEO_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
};

/**
 * Uploads a recorded video to Supabase Storage and returns its public URL.
 *
 * WHY NOT fetch. Expo SDK 57 replaces the global fetch with its own, and both
 * obvious ways of sending a file through it fail against the video bucket,
 * which only accepts video types:
 *
 *   Blob body       expo fetch overwrites Content-Type with the Blob's own type.
 *                   A Blob read from a local file has an empty type, so Storage
 *                   received application/octet-stream and refused it (415).
 *   FormData part   expo fetch rejects React Native's { uri, name, type } file
 *                   part outright: "Unsupported FormDataPart implementation".
 *                   See expo/src/winter/fetch/convertFormData.ts.
 *
 * uploadAsync is Expo's native uploader. It streams the file from disk, so the
 * video is never held in JavaScript memory, and it sends the headers given here
 * unchanged. A raw body typed video/mp4 is exactly what the bucket was checked
 * to accept.
 */
export const uploadSubmissionVideo = async (fileUri: string): Promise<string> => {
  const guessed = fileUri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = guessed in VIDEO_TYPES ? guessed : 'mp4';

  // The API picks the path and the bucket, so one user cannot overwrite
  // another's video by choosing a name.
  const res = await apiClient.get('/upload/signature', { params: { ext } });
  const { uploadUrl, publicUrl } = res.data.data as { uploadUrl: string; publicUrl: string };

  const result = await FileSystem.uploadAsync(uploadUrl, fileUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'content-type': VIDEO_TYPES[ext]! },
  });

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Video upload failed (${result.status}): ${result.body}`);
  }
  return publicUrl;
};
