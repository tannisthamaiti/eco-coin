import { Router, Request, Response } from "express";
import { SubmissionEnvelopeSchema } from "@repo/shared";
import { requireAuth } from "../auth/auth.middleware.js";
import { ApiError } from "../../utils/api-response.js";
import { cerebrasConfigured, cerebrasJson } from "../verification/providers/cerebras.js";
import { createVerifier, type ImageFetcher, type Verifier } from "./verifier.service.js";
import { verifierStoreFromEnv } from "./verifier.store.js";

/**
 * Mini-app verifier routes, mounted at /api/v1/verifier.
 *
 *   GET  /:template/:version/options                                  drives the app can offer
 *   POST /:template/:version/submissions                               { meta, data }
 *   GET  /:template/:version/submissions/:participationId/:seqNum      checking | checked + verdict
 */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Photo URLs come from the user, so only hosts we serve are fetched (the R2
 * public base, plus VERIFIER_IMAGE_HOSTS). Anything else is skipped rather
 * than letting the server fetch arbitrary addresses.
 */
const fetchImage: ImageFetcher = async (url) => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const allowed = new Set(
    [process.env.R2_PUBLIC_BASE_URL, ...(process.env.VERIFIER_IMAGE_HOSTS ?? "").split(",")]
      .map((h) => (h ?? "").trim())
      .filter(Boolean)
      .map((h) => {
        try { return new URL(h.includes("://") ? h : `https://${h}`).host; } catch { return ""; }
      })
      .filter(Boolean),
  );
  if (u.protocol !== "https:" || !allowed.has(u.host)) return null;
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length <= MAX_IMAGE_BYTES ? buf : null;
};

let verifier: Verifier | null | undefined;
function getVerifier(): Verifier {
  if (verifier === undefined) {
    const store = verifierStoreFromEnv();
    verifier = store && cerebrasConfigured()
      ? createVerifier({
          store,
          judge: async ({ system, user }) => {
            const out = await cerebrasJson<unknown>({ system, user, maxTokens: 3000 });
            return { value: out.value, model: out.model };
          },
          fetchImage,
        })
      : null;
  }
  if (!verifier) throw new ApiError(503, "The verifier is not set up on this server (VERIFIER_R2_BUCKET or CEREBRAS_API_KEY missing).");
  return verifier;
}

const userIdOf = (req: Request): string => (req as any).user.userId;
const p = (req: Request, name: string) => String(req.params[name]);

const router: Router = Router();

router.get("/:template/:version/options", requireAuth, async (req: Request, res: Response) => {
  res.json({ success: true, data: await getVerifier().options(p(req, "template"), p(req, "version")) });
});

router.post("/:template/:version/submissions", requireAuth, async (req: Request, res: Response) => {
  const envelope = SubmissionEnvelopeSchema.parse(req.body);
  const out = await getVerifier().submit(userIdOf(req), p(req, "template"), p(req, "version"), envelope);
  res.status(out.created ? 202 : 200).json({ success: true, data: out });
});

router.get("/:template/:version/submissions/:participationId/:seqNum", requireAuth, async (req: Request, res: Response) => {
  const data = await getVerifier().status(
    userIdOf(req), p(req, "template"), p(req, "version"), p(req, "participationId"), Number(p(req, "seqNum")),
  );
  res.json({ success: true, data });
});

export default router;
