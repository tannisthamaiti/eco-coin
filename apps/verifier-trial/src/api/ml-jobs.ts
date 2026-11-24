import { MlClaimSchema, MlHeartbeatSchema, MlResultPostSchema } from "@repo/shared";
import { checkMlSignature, ML_SIGNATURE_HEADER, mlSecretsFromEnv } from "../../../api/src/modules/verifier/verifier.mlsign.js";
import { query, send, setup, type Req, type Res } from "../common.js";

/**
 * The recital worker's calls in the ML verifier contract v1. vercel.json maps:
 *
 *   POST /ml/v1/jobs/claim            -> ?action=claim                 200 { jobs: [...] } or 204
 *   POST /ml/v1/jobs/:jobId/heartbeat -> ?action=heartbeat&id=:jobId   200 { jobId, leaseUntil }
 *   POST /ml/v1/jobs/:jobId/result    -> ?action=result&id=:jobId      200 { jobId, status, duplicate }
 *
 * Every call carries X-Tapatap-Signature (verifier.mlsign.ts), not a bearer secret.
 * Errors are { statusCode, success: false, message }. The old /api/v1/recitations/worker/*
 * routes stay until the Hetzner worker runs the v1 code.
 */
async function rawBody(req: Req): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : (c as Buffer));
  return Buffer.concat(chunks).toString("utf-8");
}

const fail = (res: Res, statusCode: number, message: string) => send(res, statusCode, { statusCode, success: false, message });

export default async function mlJobs(req: Req, res: Res) {
  if (req.method !== "POST") return fail(res, 405, "Use POST.");
  try {
    const raw = await rawBody(req);
    const header = req.headers[ML_SIGNATURE_HEADER];
    const bad = checkMlSignature(Array.isArray(header) ? header[0] : header, raw, mlSecretsFromEnv());
    if (bad) return fail(res, 401, bad);
    const json = raw ? JSON.parse(raw) : {};
    const { verifier } = setup();
    const action = query(req, "action");
    const id = query(req, "id");
    if (action === "claim") {
      const { kinds } = MlClaimSchema.parse(json);
      const job = await verifier.claimJob(kinds); // one at a time: the worker has one core
      if (!job) { res.statusCode = 204; return res.end(); }
      return send(res, 200, { success: true, data: { jobs: [job] } });
    }
    if (action === "heartbeat") {
      const { leaseToken } = MlHeartbeatSchema.parse(json);
      return send(res, 200, { success: true, data: await verifier.heartbeatJob(id, leaseToken) });
    }
    if (action === "result") {
      const { leaseToken, result } = MlResultPostSchema.parse(json);
      return send(res, 200, { success: true, data: await verifier.finishJob(id, leaseToken, result) });
    }
    return fail(res, 404, "Use /ml/v1/jobs/claim, /ml/v1/jobs/{jobId}/heartbeat or /ml/v1/jobs/{jobId}/result.");
  } catch (err: any) {
    if (err instanceof SyntaxError) return fail(res, 400, "The body is not JSON.");
    if (err?.name === "ZodError" && Array.isArray(err.issues)) {
      return fail(res, 422, err.issues.map((i: any) => `${i.path.join(".")}: ${i.message}`).join("; ").slice(0, 500));
    }
    const status = err?.statusCode ?? 500;
    if (status >= 500) console.error("[ml-jobs]", err);
    return fail(res, status, status >= 500 ? "Something went wrong." : err?.message ?? "Request refused.");
  }
}
