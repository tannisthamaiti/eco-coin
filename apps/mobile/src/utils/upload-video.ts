import { apiClient } from '../api/client';

const VIDEO_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
};

/**
 * Uploads a recorded video to Supabase Storage and returns its public URL.
 *
 * Unlike the photo path, this never builds a base64 string. Even at 480p a
 * 30-second video is megabytes, and holding it as JavaScript text on a low-end
 * phone is how an upload crashes the app. Fetching the local file URI gives a
 * Blob whose bytes stay in native memory, and that Blob is sent as the body.
 */
export const uploadSubmissionVideo = async (fileUri: string): Promise<string> => {
  const guessed = fileUri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = guessed in VIDEO_TYPES ? guessed : 'mp4';

  // The API picks the path and the bucket, so one user cannot overwrite
  // another's video by choosing a name.
  const res = await apiClient.get('/upload/signature', { params: { ext } });
  const { uploadUrl, publicUrl } = res.data.data as { uploadUrl: string; publicUrl: string };

  const local = await fetch(fileUri);
  const blob = await local.blob();

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': VIDEO_TYPES[ext]! },
    body: blob,
  });

  if (!put.ok) {
    const detail = await put.text();
    throw new Error(`Video upload failed (${put.status}): ${detail}`);
  }
  return publicUrl;
};
