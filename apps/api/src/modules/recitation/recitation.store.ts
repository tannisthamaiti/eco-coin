import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { r2Video } from "../upload/video-storage.js";

/**
 * Where recitation attempts, results and decisions live: JSON files in R2, the
 * same way the mini-app verifier keeps its submissions and verdicts. No database.
 *
 * Every state change is a new file written "only if it does not exist yet"
 * (R2 honours If-None-Match: * on PUT), so two requests racing for the same step
 * cannot both win: a second submit, a second worker claim of the same try, or a
 * second officer decision is refused by R2 itself.
 *
 * The files sit under RECITATION_PREFIX (default verifier/recitation/) in the
 * video bucket. barterwater-videos is public at videos.escache.org, and the
 * Cloudflare rule that blocks /verifier/ there also covers this folder; the API
 * reads it through the private S3 API.
 */
export interface RecitationStore {
  getText(key: string): Promise<string | null>;
  /** True when the file was created, false when the name was already taken. */
  putIfAbsent(key: string, body: string): Promise<boolean>;
  put(key: string, body: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

export function recitationPrefix(): string {
  const p = (process.env.RECITATION_PREFIX ?? "verifier/recitation/").replace(/^\/+/, "");
  return p === "" || p.endsWith("/") ? p : `${p}/`;
}

type R2 = { client: import("@aws-sdk/client-s3").S3Client; bucket: string };

export class R2RecitationStore implements RecitationStore {
  constructor(private r2: R2, private prefix: string) {}
  private k = (key: string) => `${this.prefix}${key}`;

  async getText(key: string) {
    try {
      const out = await this.r2.client.send(new GetObjectCommand({ Bucket: this.r2.bucket, Key: this.k(key) }));
      return (await out.Body?.transformToString("utf-8")) ?? null;
    } catch (err: any) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async putIfAbsent(key: string, body: string) {
    try {
      await this.r2.client.send(new PutObjectCommand({
        Bucket: this.r2.bucket, Key: this.k(key), Body: body, ContentType: "application/json", IfNoneMatch: "*",
      }));
      return true;
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 412 || err?.name === "PreconditionFailed") return false;
      throw err;
    }
  }

  async put(key: string, body: string) {
    await this.r2.client.send(new PutObjectCommand({ Bucket: this.r2.bucket, Key: this.k(key), Body: body, ContentType: "application/json" }));
  }

  async list(prefix: string) {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const out = await this.r2.client.send(new ListObjectsV2Command({ Bucket: this.r2.bucket, Prefix: this.k(prefix), ContinuationToken: token }));
      for (const o of out.Contents ?? []) if (o.Key) keys.push(o.Key.slice(this.prefix.length));
      token = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (token);
    return keys.sort();
  }

  async delete(key: string) {
    await this.r2.client.send(new DeleteObjectCommand({ Bucket: this.r2.bucket, Key: this.k(key) }));
  }
}

/** In memory, for tests. */
export class MemoryRecitationStore implements RecitationStore {
  files = new Map<string, string>();
  async getText(key: string) { return this.files.get(key) ?? null; }
  async putIfAbsent(key: string, body: string) {
    if (this.files.has(key)) return false;
    this.files.set(key, body);
    return true;
  }
  async put(key: string, body: string) { this.files.set(key, body); }
  async list(prefix: string) { return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort(); }
  async delete(key: string) { this.files.delete(key); }
}

let current: RecitationStore | null | undefined;

/** The store from the environment (the R2 video bucket), or null while R2 is not set up. */
export function recitationStore(): RecitationStore | null {
  if (current !== undefined) return current;
  const r2 = r2Video();
  current = r2 ? new R2RecitationStore(r2, recitationPrefix()) : null;
  return current;
}

/** Tests swap in a MemoryRecitationStore. */
export function setRecitationStore(store: RecitationStore | null) {
  current = store;
}
