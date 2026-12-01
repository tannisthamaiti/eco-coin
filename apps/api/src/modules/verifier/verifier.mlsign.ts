import crypto from "crypto";

/**
 * Contract v1 request signature for the ML worker routes (/ml/v1/jobs/...), replacing the
 * static RECITATION_WORKER_SECRET bearer:
 *
 *   X-Tapatap-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + raw body)>
 *
 * Requests more than 300 s off are refused. Several secrets may be live at once (rotation).
 */
export const ML_SIGNATURE_HEADER = "x-tapatap-signature";
export const ML_SIGNATURE_SKEW_S = 300;

export function signMlRequest(secret: string, rawBody: string | Buffer, t = Math.floor(Date.now() / 1000)): string {
  const mac = crypto.createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest("hex");
  return `t=${t},v1=${mac}`;
}

/** null when the header is valid for one of the secrets, else the reason it is not. */
export function checkMlSignature(header: string | undefined, rawBody: string | Buffer, secrets: string[],
  nowS = Math.floor(Date.now() / 1000)): string | null {
  const usable = secrets.filter((s) => s.length >= 32);
  if (!usable.length) return "No worker secret is set on this server.";
  const m = /^t=(\d{9,11}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return "Missing or malformed X-Tapatap-Signature.";
  const t = Number(m[1]);
  if (Math.abs(nowS - t) > ML_SIGNATURE_SKEW_S) return "Signature timestamp is more than 300 s off.";
  const got = Buffer.from(m[2]!, "hex");
  const ok = usable.some((s) => {
    const want = Buffer.from(signMlRequest(s, rawBody, t).slice(-64), "hex");
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  });
  return ok ? null : "Signature does not match.";
}

/**
 * The secrets in force: ML_WORKER_SECRETS (comma separated, two during rotation), else the
 * old RECITATION_WORKER_SECRET, so moving to v1 needs no new secret.
 */
export function mlSecretsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const list = (env.ML_WORKER_SECRETS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : [env.RECITATION_WORKER_SECRET ?? ""].filter(Boolean);
}
