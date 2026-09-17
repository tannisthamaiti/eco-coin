import { apiClient } from '../api/client';

/**
 * Uploads a submission photo to Supabase Storage and returns its public URL.
 *
 * Replaces the Cloudinary path. The server signs a one-shot URL; the file goes
 * straight from the device to Storage and never through our API.
 *
 * The photo arrives here as base64 because that is what the camera component
 * already produces, and because React Native's FormData mangles file objects.
 * Storage wants raw bytes, so it is decoded before sending -- base64 is also
 * ~33% larger on the wire, which matters on a rural connection.
 */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * base64 -> Uint8Array, without Buffer or a polyfill dependency. Also used by
 * the video upload, which reads each part of a file as base64.
 */
export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
  const nativeAtob = (globalThis as any).atob as ((s: string) => string) | undefined;

  if (nativeAtob) {
    const binary = nativeAtob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  // Fallback: four base64 characters carry three bytes.
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]!) << 18) |
      (B64.indexOf(clean[i + 1]!) << 12) |
      (B64.indexOf(clean[i + 2]!) << 6) |
      B64.indexOf(clean[i + 3]!);
    if (p < out.length) out[p++] = (n >> 16) & 0xff;
    if (p < out.length) out[p++] = (n >> 8) & 0xff;
    if (p < out.length) out[p++] = n & 0xff;
  }
  return out;
}

export const uploadSubmissionPhoto = async (base64String: string): Promise<string> => {
  // 1. Ask our API for a signed URL. It decides the path, so one user cannot
  //    overwrite another's photo by choosing a name.
  const res = await apiClient.get('/upload/signature', { params: { ext: 'jpg' } });
  const { uploadUrl, publicUrl } = res.data.data as { uploadUrl: string; publicUrl: string };

  // 2. base64 -> bytes. Hermes exposes atob, but it is not in the TS lib set
  //    here, so it is reached through globalThis with a hand-rolled fallback
  //    rather than pulling in @types/node just for Buffer.
  const bytes = base64ToBytes(base64String);

  // 3. PUT straight to Storage. The token is already in the signed URL, so no
  //    auth header -- and deliberately none, since sending our API's JWT to
  //    Storage would leak it to a different service.
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    // React Native's fetch is whatwg-fetch over XMLHttpRequest, whose send()
    // accepts an ArrayBufferView -- but RN's BodyInit type omits it. The cast
    // is a typing gap, not a runtime one.
    body: bytes as unknown as BodyInit,
  });

  if (!put.ok) {
    const detail = await put.text();
    throw new Error(`Photo upload failed (${put.status}): ${detail}`);
  }

  return publicUrl;
};
