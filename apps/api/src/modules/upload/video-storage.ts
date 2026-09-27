import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Where videos are kept: Cloudflare R2 when it is set up, Supabase Storage
 * otherwise. Photos are not affected and stay on Supabase.
 *
 * WHY R2 FOR VIDEOS. Every video is downloaded at least once, by the server to
 * check it and usually by an officer to watch it, and R2 does not charge for
 * downloads. See the BarterWater Evidence Storage comparison.
 *
 * WHY MULTIPART. A video from the phone's gallery can be up to 200 MB. Sent as
 * one request, a dropped rural connection at 180 MB means starting again. In
 * 10 MB parts, a failed part is retried on its own, and each part is a request
 * a slow connection can finish.
 *
 * SWITCHED OFF until every one of these is set in the API's environment:
 *
 *   R2_ACCOUNT_ID          the Cloudflare account id
 *   R2_ACCESS_KEY_ID       an R2 API token's access key, with write access to the bucket
 *   R2_SECRET_ACCESS_KEY   that token's secret
 *   R2_VIDEO_BUCKET        the bucket's name
 *   R2_PUBLIC_BASE_URL     where the bucket is readable, e.g. https://videos.example.org
 *
 * R2_ENDPOINT, when set, replaces the endpoint worked out from R2_ACCOUNT_ID:
 * for a bucket under an EU jurisdiction, or a local S3-compatible server in a
 * test.
 *
 * R2 cannot guarantee the files stay in India. Switching this on is a decision
 * about data residency as well as cost.
 */

/**
 * Every part but the last must be the same size, and at least 5 MiB, so this
 * is the smallest R2 allows. The phone holds one part in memory at a time, as
 * base64 text and again as bytes, so smaller parts mean a smaller peak on a
 * cheap phone and less to send again when one fails.
 */
export const PART_SIZE = 5 * 1024 * 1024;

/** The largest video accepted, the same as the Supabase limits it replaces. */
export const MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024;

/** A part URL has to outlast a slow upload of every part before it. */
const PART_URL_SECONDS = 6 * 60 * 60;

export type R2Video = { bucket: string; publicBase: string; client: S3Client };

let cached: R2Video | null | undefined;

/** The R2 video bucket, or null while R2 is not set up. */
export function r2Video(): R2Video | null {
  if (cached !== undefined) return cached;
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_VIDEO_BUCKET, R2_PUBLIC_BASE_URL, R2_ENDPOINT } = process.env;
  const endpoint = R2_ENDPOINT || (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");

  if (!endpoint || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_VIDEO_BUCKET || !R2_PUBLIC_BASE_URL) {
    cached = null;
    return cached;
  }

  cached = {
    bucket: R2_VIDEO_BUCKET,
    publicBase: R2_PUBLIC_BASE_URL.replace(/\/+$/, ""),
    client: new S3Client({
      region: "auto",
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
      // Recent AWS SDKs add a checksum to every upload by default. R2 does not
      // accept all of them, and a presigned part URL carrying one would fail
      // for the phone. Only send checksums when the operation requires them.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
  return cached;
}

export function publicVideoUrl(r2: R2Video, key: string): string {
  return `${r2.publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export type MultipartPlan = {
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string }[];
};

/** Opens a multipart upload and signs a PUT URL for every part the file needs. */
export async function startMultipart(r2: R2Video, key: string, contentType: string, bytes: number): Promise<MultipartPlan> {
  const { UploadId } = await r2.client.send(
    new CreateMultipartUploadCommand({ Bucket: r2.bucket, Key: key, ContentType: contentType }),
  );
  if (!UploadId) throw new Error("R2 did not open the upload");

  const count = Math.max(1, Math.ceil(bytes / PART_SIZE));
  const parts = await Promise.all(
    Array.from({ length: count }, async (_, i) => ({
      partNumber: i + 1,
      url: await getSignedUrl(
        r2.client,
        new UploadPartCommand({ Bucket: r2.bucket, Key: key, UploadId, PartNumber: i + 1 }),
        { expiresIn: PART_URL_SECONDS },
      ),
    })),
  );
  return { uploadId: UploadId, partSize: PART_SIZE, parts };
}

export async function completeMultipart(
  r2: R2Video,
  key: string,
  uploadId: string,
  parts: { partNumber: number; etag: string }[],
): Promise<void> {
  await r2.client.send(
    new CompleteMultipartUploadCommand({
      Bucket: r2.bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: {
        Parts: [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
      },
    }),
  );
}

/** Frees the parts of an upload that will not be finished, so they are not billed. */
export async function abortMultipart(r2: R2Video, key: string, uploadId: string): Promise<void> {
  await r2.client.send(new AbortMultipartUploadCommand({ Bucket: r2.bucket, Key: key, UploadId: uploadId }));
}

/**
 * Stores a file the server made itself, such as a video cut to 30 seconds or a
 * frame taken from one. Returns its public URL, or null while R2 is not set up,
 * in which case the caller stores it on Supabase as before.
 */
export async function putVideoObject(key: string, body: Uint8Array, contentType: string): Promise<string | null> {
  const r2 = r2Video();
  if (!r2) return null;
  await r2.client.send(new PutObjectCommand({ Bucket: r2.bucket, Key: key, Body: body, ContentType: contentType }));
  return publicVideoUrl(r2, key);
}
