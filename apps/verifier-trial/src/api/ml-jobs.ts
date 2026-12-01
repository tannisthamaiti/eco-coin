import crypto from "crypto";
import { MlClaimSchema, MlHeartbeatSchema, MlResultPostSchema } from "@repo/shared";
import { z } from "zod";
import { checkMlSignature, ML_SIGNATURE_HEADER, mlSecretsFromEnv } from "../../../api/src/modules/verifier/verifier.mlsign.js";
import { CLASSIFY_STAGE } from "../../../api/src/modules/verifier/upload-checks.js";
import { TEMPLATE, query, send, setup, uploadChecksSetup, type Req, type Res } from "../common.js";

/**
 * The recital worker's calls in the ML verifier contract v1. vercel.json maps:
 *
 *   POST /ml/v1/jobs/claim            -> ?action=claim                 200 { jobs: [...] } or 204
 *   POST /ml/v1/jobs/:jobId/heartbeat -> ?action=heartbeat&id=:jobId   200 { jobId, leaseUntil }
 *   POST /ml/v1/jobs/:jobId/result    -> ?action=result&id=:jobId      200 { jobId, status, duplicate }
 *   POST /v1/checks                   -> ?action=check                 200 CheckResult (photo or video frames, run now)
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
    if (action === "check") return send(res, 200, await runCheck(CheckRequestSchema.parse(json)));
    // "classify": a video that just landed in R2, tree or Paani (upload-checks.ts). Submitted
    // recitals go first; classify jobs are claimed when no recital is waiting.
    const isClassify = id.endsWith(`:${CLASSIFY_STAGE}`);
    if (action === "claim") {
      const asked: unknown[] = Array.isArray(json?.kinds) ? json.kinds : ["recitation"];
      const rest = asked.filter((k) => k !== "classify");
      let job: unknown = rest.length ? await verifier.claimJob(MlClaimSchema.parse({ ...json, kinds: rest }).kinds) : null;
      if (!job && asked.includes("classify")) job = await uploadChecksSetup().claim();
      if (!job) { res.statusCode = 204; return res.end(); }
      return send(res, 200, { success: true, data: { jobs: [job] } });
    }
    if (action === "heartbeat") {
      const { leaseToken } = MlHeartbeatSchema.parse(json);
      const data = isClassify ? await uploadChecksSetup().heartbeat(id, leaseToken) : await verifier.heartbeatJob(id, leaseToken);
      return send(res, 200, { success: true, data });
    }
    if (action === "result") {
      const { leaseToken, result } = MlResultPostSchema.parse(json);
      const data = isClassify ? await uploadChecksSetup().finish(id, leaseToken, result) : await verifier.finishJob(id, leaseToken, result);
      return send(res, 200, { success: true, data });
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

const CheckRequestSchema = z.object({
  contractVersion: z.literal("1"),
  jobId: z.string().regex(/^[A-Za-z0-9_-]{1,80}:ml\.(image_assess|video_assess|recitation)$/),
  kind: z.enum(["image_assess", "video_assess", "recitation"]),
  model: z.object({ id: z.string().max(80), version: z.string().max(40) }).passthrough(),
  deadline: z.string().max(40).optional(),
  evidence: z.array(z.object({ role: z.enum(["photo", "frame", "video", "audio"]), url: z.string().url() }).passthrough()).min(1).max(10),
  task: z.object({
    versionId: z.string().max(80).optional(),
    option: z.object({
      id: z.string().max(80),
      label: z.object({ en: z.string().max(200), hi: z.string().max(200).optional() }),
      creatorNotes: z.string().max(1000),
    }),
  }).passthrough(),
  history: z.array(z.unknown()).max(3).optional(),
});

/** tree-plantation@2.0.0 or …@v2 -> v2; the trial's prompts are stored per vN. */
function versionOf(versionId?: string) {
  const m = /@v?(\d+)/.exec(versionId ?? "");
  return m ? `v${m[1]}` : "v2";
}

/** POST /v1/checks: the real photo / frames check (Cerebras), not stored. Recitals use the jobs queue. */
async function runCheck(req: z.infer<typeof CheckRequestSchema>) {
  if (req.kind === "recitation") throw Object.assign(new Error("recitation checks use the /ml/v1/jobs queue"), { statusCode: 400 });
  const t0 = Date.now();
  const { verifier } = setup();
  const imageUrls = req.evidence.filter((e) => e.role === "photo" || e.role === "frame").map((e) => e.url);
  const o = req.task.option;
  const base = { contractVersion: "1" as const, jobId: req.jobId, checkedAt: new Date().toISOString() };
  if (!imageUrls.length) {
    return { ...base, status: "permanent_error", model: { id: req.model.id, version: req.model.version },
      error: { code: "MEDIA_UNREADABLE", message: "Send the photos or video frames as evidence with role photo or frame." },
      rawOutputSha256: crypto.createHash("sha256").update("").digest("hex"), timing: { inferenceMs: 0 } };
  }
  try {
    const out = await verifier.checkOnce(TEMPLATE, versionOf(req.task.versionId), {
      option: { id: o.id, label: { en: o.label.en, hi: o.label.hi ?? "" }, description: o.creatorNotes, check: "llm" } as any,
      imageUrls,
      ...(req.kind === "video_assess" ? { media: `${imageUrls.length} frames from one video` } : {}),
    });
    const rawOutputSha256 = crypto.createHash("sha256").update(out.raw).digest("hex");
    const [id, version] = (out.model || "none").split("@");
    if (!out.verdict) {
      return { ...base, status: "permanent_error", model: { id: req.model.id, version: req.model.version },
        error: { code: "MEDIA_UNREADABLE", message: "None of the evidence URLs could be read as an image." },
        rawOutputSha256, timing: { inferenceMs: Date.now() - t0 } };
    }
    const v = out.verdict;
    const code = v.result === "PASS" ? "COUNT_OK" : v.result === "FAIL" ? "NO_PLANT_DETECTED" : "CHECK_FAILED";
    return {
      ...base, status: "completed",
      result: {
        suggestedOutcome: v.result, score: v.score,
        reasons: v.reasons.slice(0, 5).map((text) => ({ code, text: { en: text, hi: "" } })),
        metrics: { kind: req.kind, count: v.count ?? null, imagesUnreadable: out.unreadable },
        flags: out.unreadable ? ["SOME_EVIDENCE_UNREADABLE"] : [],
      },
      model: { id, version: version ?? "" }, rawOutputSha256, timing: { inferenceMs: Date.now() - t0 },
    };
  } catch (err: any) {
    if (err?.statusCode && err.statusCode < 500) throw err;
    console.error("[v1/checks]", err);
    return { ...base, status: "retryable_error", model: { id: req.model.id, version: req.model.version },
      error: { code: "OVERLOADED", message: "The model could not be reached. Try again with backoff." },
      rawOutputSha256: crypto.createHash("sha256").update("").digest("hex"), timing: { inferenceMs: Date.now() - t0 } };
  }
}
