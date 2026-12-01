/**
 * SigV4 query presigning for R2's S3 API, with WebCrypto only (no SDK in the Worker).
 * Path-style URL: https://<account>.r2.cloudflarestorage.com/<bucket>/<key>.
 * When contentType is given it is a signed header, so the caller must send exactly that type.
 *
 * The Worker talks to R2 only through these signed URLs (no R2 binding): one set of keys
 * serves presigning and the rest, and the bucket can live in any account.
 */
const enc = new TextEncoder();

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256Hex = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function hmac(key: ArrayBuffer | Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(msg));
}
/** RFC 3986 encoding, as SigV4 wants it. */
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type R2Keys = { accountId: string; accessKeyId: string; secretAccessKey: string };

export type SignInput = R2Keys & {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  bucket: string;
  /** Object key; "" for bucket-level calls such as ListObjectsV2. */
  key: string;
  query?: [string, string][];
  contentType?: string;
  expiresIn: number;
  now: Date;
};

export async function presign(p: SignInput): Promise<string> {
  const host = `${p.accountId}.r2.cloudflarestorage.com`;
  const amzDate = p.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // 20261126T190000Z
  const day = amzDate.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${p.bucket}/${p.key}`.split("/").map(rfc3986).join("/"); // "/bucket/" for bucket-level calls, as the SDK does
  const signedHeaders = p.contentType ? "content-type;host" : "host";
  const query: [string, string][] = [
    ...(p.query ?? []),
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD"],
    ["X-Amz-Credential", `${p.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(p.expiresIn)],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  const qs = query.map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).sort().join("&");
  const headers = `${p.contentType ? `content-type:${p.contentType}\n` : ""}host:${host}\n`;
  const canonical = [p.method, path, qs, headers, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonical)].join("\n");
  let k: ArrayBuffer = await hmac(enc.encode(`AWS4${p.secretAccessKey}`), day);
  for (const part of ["auto", "s3", "aws4_request"]) k = await hmac(k, part);
  const sig = hex(await hmac(k, toSign));
  return `https://${host}${path}?${qs}&X-Amz-Signature=${sig}`;
}

/** The URL handed to the browser: a PUT of one object with a fixed Content-Type. */
export const presignPut = (p: R2Keys & { bucket: string; key: string; contentType: string; expiresIn: number; now: Date }) =>
  presign({ ...p, method: "PUT", query: [["x-id", "PutObject"]] });

/** Minimal R2 client over signed URLs: what the upload service needs and nothing more. */
export class R2 {
  constructor(private keys: R2Keys, readonly bucket: string) {}
  private url(method: SignInput["method"], key: string, extra: Partial<SignInput> = {}) {
    return presign({ ...this.keys, method, bucket: this.bucket, key, expiresIn: 300, now: new Date(), ...extra });
  }
  private async call(method: SignInput["method"], key: string, init: RequestInit = {}, extra: Partial<SignInput> = {}) {
    const res = await fetch(await this.url(method, key, extra), { method, ...init });
    if (res.status === 404) { await res.body?.cancel(); return null; }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`R2 ${method} ${key || "(bucket)"}: ${res.status} ${text.slice(0, 300)}`);
    }
    return res;
  }
  get(key: string) { return this.call("GET", key); }
  async head(key: string): Promise<{ size: number } | null> {
    const r = await this.call("HEAD", key);
    return r ? { size: Number(r.headers.get("content-length") ?? 0) } : null;
  }
  async putJson(key: string, value: unknown) {
    const contentType = "application/json";
    await this.call("PUT", key, { body: JSON.stringify(value), headers: { "content-type": contentType } }, { contentType });
  }
  async delete(key: string) { await this.call("DELETE", key); }
  async getJson(key: string): Promise<any | null> {
    const r = await this.get(key);
    return r ? JSON.parse(await r.text()) : null;
  }
  /** Object keys under prefix, oldest name first (one page, up to 1000). */
  async list(prefix: string): Promise<string[]> {
    const r = await this.call("GET", "", {}, { query: [["list-type", "2"], ["prefix", prefix], ["max-keys", "1000"]] });
    const xml = r ? await r.text() : "";
    return [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]!.replace(/&amp;/g, "&")).sort();
  }
  async exists(key: string) { return (await this.head(key)) !== null; }
  /** A signed GET link for one object. */
  getUrl(key: string, expiresIn: number) {
    return presign({ ...this.keys, method: "GET", bucket: this.bucket, key, expiresIn, now: new Date() });
  }
  /** A signed PUT link for one object with a fixed Content-Type. */
  putUrl(key: string, contentType: string, expiresIn: number) {
    return presign({ ...this.keys, method: "PUT", bucket: this.bucket, key, contentType, expiresIn, now: new Date(),
      query: [["x-id", "PutObject"]] });
  }
  /** True when at least one object sits under prefix. */
  async any(prefix: string): Promise<boolean> {
    const r = await this.call("GET", "", {}, { query: [["list-type", "2"], ["prefix", prefix], ["max-keys", "1"]] });
    const xml = r ? await r.text() : "";
    return Number(xml.match(/<KeyCount>(\d+)<\/KeyCount>/)?.[1] ?? 0) > 0;
  }
}
