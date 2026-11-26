/**
 * SigV4 query presigning for a single R2 PUT, with WebCrypto only (no SDK in the Worker).
 * Path-style URL: https://<account>.r2.cloudflarestorage.com/<bucket>/<key>.
 * Content-Type is a signed header, so the browser must PUT with exactly the mime it asked for.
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

export type PresignInput = {
  accountId: string; accessKeyId: string; secretAccessKey: string;
  bucket: string; key: string; contentType: string; expiresIn: number; now: Date;
};

export async function presignPut(p: PresignInput): Promise<string> {
  const host = `${p.accountId}.r2.cloudflarestorage.com`;
  const amzDate = p.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // 20261126T190000Z
  const day = amzDate.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${p.bucket}/${p.key}`.split("/").map(rfc3986).join("/");
  const signedHeaders = "content-type;host";
  const query: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD"],
    ["X-Amz-Credential", `${p.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(p.expiresIn)],
    ["X-Amz-SignedHeaders", signedHeaders],
    ["x-id", "PutObject"], // as the AWS SDK sends it, so the test can compare URLs exactly
  ];
  const qs = query.map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).sort().join("&");
  const canonical = ["PUT", path, qs, `content-type:${p.contentType}\nhost:${host}\n`, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonical)].join("\n");
  let k: ArrayBuffer = await hmac(enc.encode(`AWS4${p.secretAccessKey}`), day);
  for (const part of ["auto", "s3", "aws4_request"]) k = await hmac(k, part);
  const sig = hex(await hmac(k, toSign));
  return `https://${host}${path}?${qs}&X-Amz-Signature=${sig}`;
}
