import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Where the verifier keeps prompts, event options, submissions and verdicts.
 *
 * Only a handful of operations are needed, so the verifier runs on Cloudflare
 * R2 without a database:
 *   - read a file by its exact name
 *   - create a file only if that name is not taken yet (the duplicate guard)
 *   - write or replace a file
 *   - list the names under a prefix (one participant's past submissions)
 */
export interface VerifierStore {
  getText(key: string): Promise<string | null>;
  getBytes(key: string): Promise<Buffer | null>;
  /** True when the file was created, false when the name was already taken. */
  putIfAbsent(key: string, body: string, contentType?: string): Promise<boolean>;
  put(key: string, body: string | Buffer, contentType?: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  /** Removes a file; used only for queue markers, never for submissions or verdicts. */
  delete?(key: string): Promise<void>;
}

/**
 * Cloudflare R2. The verifier's files sit under a folder (VERIFIER_PREFIX) of a
 * bucket. barterwater-videos is public at videos.escache.org, so that folder
 * must be blocked on the public domain with a Cloudflare rule: the verifier
 * itself reads through the private S3 API and is not affected by the block.
 */
export class R2VerifierStore implements VerifierStore {
  constructor(private client: S3Client, private bucket: string) {}

  private async get(key: string) {
    try {
      return await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async getText(key: string): Promise<string | null> {
    const out = await this.get(key);
    return out ? ((await out.Body?.transformToString("utf-8")) ?? null) : null;
  }

  async getBytes(key: string): Promise<Buffer | null> {
    const out = await this.get(key);
    if (!out?.Body) return null;
    return Buffer.from(await out.Body.transformToByteArray());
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

  async put(key: string, body: string | Buffer, contentType = "application/json"): Promise<void> {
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

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Puts every key under a folder, so the verifier can share a bucket with other data. */
export class PrefixedStore implements VerifierStore {
  constructor(private inner: VerifierStore, readonly prefix: string) {}
  private k = (key: string) => `${this.prefix}${key}`;
  getText(key: string) { return this.inner.getText(this.k(key)); }
  getBytes(key: string) { return this.inner.getBytes(this.k(key)); }
  putIfAbsent(key: string, body: string, contentType?: string) { return this.inner.putIfAbsent(this.k(key), body, contentType); }
  put(key: string, body: string | Buffer, contentType?: string) { return this.inner.put(this.k(key), body, contentType); }
  async delete(key: string) { await this.inner.delete?.(this.k(key)); }
  async list(prefix: string) {
    return (await this.inner.list(this.k(prefix))).map((key) => key.slice(this.prefix.length));
  }
}

/** In memory, for tests and local runs without R2. */
export class MemoryVerifierStore implements VerifierStore {
  files = new Map<string, string | Buffer>();
  async getText(key: string) {
    const v = this.files.get(key);
    return v === undefined ? null : v.toString();
  }
  async getBytes(key: string) {
    const v = this.files.get(key);
    return v === undefined ? null : Buffer.isBuffer(v) ? v : Buffer.from(v);
  }
  async putIfAbsent(key: string, body: string) {
    if (this.files.has(key)) return false;
    this.files.set(key, body);
    return true;
  }
  async put(key: string, body: string | Buffer) { this.files.set(key, body); }
  async delete(key: string) { this.files.delete(key); }
  async list(prefix: string) { return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort(); }
}

export function verifierPrefix(): string {
  const p = (process.env.VERIFIER_PREFIX ?? "verifier/").replace(/^\/+/, "");
  return p === "" || p.endsWith("/") ? p : `${p}/`;
}

/** The raw R2 client and bucket from the environment, for signed direct uploads; null when not set up. */
export function verifierR2FromEnv(): { client: S3Client; bucket: string } | null {
  const e = process.env;
  const bucket = e.VERIFIER_R2_BUCKET;
  const endpoint = e.R2_ENDPOINT || (e.R2_ACCOUNT_ID ? `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
  const accessKeyId = e.VERIFIER_R2_ACCESS_KEY_ID || e.R2_ACCESS_KEY_ID;
  const secretAccessKey = e.VERIFIER_R2_SECRET_ACCESS_KEY || e.R2_SECRET_ACCESS_KEY;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    bucket,
    client: new S3Client({
      region: "auto", endpoint, credentials: { accessKeyId, secretAccessKey },
      // R2 rejects the SDK's default request checksums (same as video-storage.ts).
      requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
}

let cached: VerifierStore | null | undefined;

/**
 * The verifier's store from the environment (already scoped to VERIFIER_PREFIX),
 * or null while it is not set up. Credentials default to the R2_* ones the
 * video upload uses; VERIFIER_R2_ACCESS_KEY_ID / _SECRET_ACCESS_KEY override.
 */
export function verifierStoreFromEnv(): VerifierStore | null {
  if (cached !== undefined) return cached;
  const r2 = verifierR2FromEnv();
  cached = r2 ? new PrefixedStore(new R2VerifierStore(r2.client, r2.bucket), verifierPrefix()) : null;
  return cached;
}
