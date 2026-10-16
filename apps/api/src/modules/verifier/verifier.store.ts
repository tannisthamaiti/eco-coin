import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Where the verifier keeps prompts, submissions and verdicts.
 *
 * Only four operations are needed, so the verifier can run on Cloudflare R2
 * without a database:
 *   - read a file by its exact name
 *   - create a file only if that name is not taken yet (the duplicate guard)
 *   - write or replace a file
 *   - list the names under a prefix (one participant's past submissions)
 */
export interface VerifierStore {
  getText(key: string): Promise<string | null>;
  /** True when the file was created, false when the name was already taken. */
  putIfAbsent(key: string, body: string, contentType?: string): Promise<boolean>;
  put(key: string, body: string, contentType?: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

/**
 * Cloudflare R2. The bucket must be PRIVATE: it holds people's submissions.
 * Do not point VERIFIER_R2_BUCKET at the public videos bucket.
 *
 * Credentials default to the R2_* ones the video upload already uses; set
 * VERIFIER_R2_ACCESS_KEY_ID / VERIFIER_R2_SECRET_ACCESS_KEY when that token is
 * scoped to the videos bucket only.
 */
export class R2VerifierStore implements VerifierStore {
  constructor(private client: S3Client, private bucket: string) {}

  async getText(key: string): Promise<string | null> {
    try {
      const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return (await out.Body?.transformToString("utf-8")) ?? null;
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async putIfAbsent(key: string, body: string, contentType = "application/json"): Promise<boolean> {
    try {
      // R2 honours If-None-Match: * on PUT, so two requests racing for the same
      // name cannot both win. This is what makes (participationId, seqNum)
      // a real duplicate guard without a database.
      await this.client.send(
        new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, IfNoneMatch: "*" }),
      );
      return true;
    } catch (err: any) {
      const status = err?.$metadata?.httpStatusCode;
      if (status === 412 || err?.name === "PreconditionFailed") return false;
      throw err;
    }
  }

  async put(key: string, body: string, contentType = "application/json"): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const out = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const o of out.Contents ?? []) if (o.Key) keys.push(o.Key);
      token = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (token);
    return keys.sort();
  }
}

/** In memory, for tests and local runs without R2. */
export class MemoryVerifierStore implements VerifierStore {
  files = new Map<string, string>();
  async getText(key: string) { return this.files.get(key) ?? null; }
  async putIfAbsent(key: string, body: string) {
    if (this.files.has(key)) return false;
    this.files.set(key, body);
    return true;
  }
  async put(key: string, body: string) { this.files.set(key, body); }
  async list(prefix: string) { return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort(); }
}

let cached: VerifierStore | null | undefined;

/** The R2 store from the environment, or null while it is not set up. */
export function verifierStoreFromEnv(): VerifierStore | null {
  if (cached !== undefined) return cached;
  const e = process.env;
  const bucket = e.VERIFIER_R2_BUCKET;
  const endpoint = e.R2_ENDPOINT || (e.R2_ACCOUNT_ID ? `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
  const accessKeyId = e.VERIFIER_R2_ACCESS_KEY_ID || e.R2_ACCESS_KEY_ID;
  const secretAccessKey = e.VERIFIER_R2_SECRET_ACCESS_KEY || e.R2_SECRET_ACCESS_KEY;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
    cached = null;
    return cached;
  }
  const client = new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    // R2 rejects the SDK's default request checksums (same as video-storage.ts).
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  cached = new R2VerifierStore(client, bucket);
  return cached;
}
