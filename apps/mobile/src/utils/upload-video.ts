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
 * phone is how an upload crashes the app.
 *
 * SENT AS A FORM, NOT AS A BLOB. The first version fetched the file into a Blob
 * and PUT it with a video/mp4 header. React Native replaces that header with
 * the Blob's own type, which is empty for a local file, so Storage received
 * application/octet-stream and refused it (415, invalid_mime_type): the video
 * bucket only takes video types. In a multipart form the file part carries its
 * own type, which React Native keeps, and the file is streamed from disk rather
 * than read into memory. Checked against the real bucket: a raw octet-stream
 * body is refused, a form part typed video/mp4 is stored as video/mp4.
 */
export const uploadSubmissionVideo = async (fileUri: string): Promise<string> => {
  const guessed = fileUri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? 'mp4';
  const ext = guessed in VIDEO_TYPES ? guessed : 'mp4';

  // The API picks the path and the bucket, so one user cannot overwrite
  // another's video by choosing a name.
  const res = await apiClient.get('/upload/signature', { params: { ext } });
  const { uploadUrl, publicUrl } = res.data.data as { uploadUrl: string; publicUrl: string };

  const form = new FormData();
  // React Native's FormData accepts a { uri, name, type } file descriptor,
  // which its typings do not describe; the cast is a typing gap, not a runtime one.
  form.append('file', { uri: fileUri, name: `video.${ext}`, type: VIDEO_TYPES[ext]! } as unknown as Blob);

  // No content-type header: React Native sets multipart/form-data with the
  // boundary itself, and a hand-written one would lack the boundary.
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    body: form,
  });

  if (!put.ok) {
    const detail = await put.text();
    throw new Error(`Video upload failed (${put.status}): ${detail}`);
  }
  return publicUrl;
};
