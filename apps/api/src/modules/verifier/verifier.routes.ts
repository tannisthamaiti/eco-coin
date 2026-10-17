import { Router, Request, Response } from "express";
import { SaveEventSchema, SubmissionEnvelopeSchema } from "@repo/shared";
import { requireAdmin, requireAuth } from "../auth/auth.middleware.js";
import { ApiError } from "../../utils/api-response.js";
import { cerebrasConfigured, cerebrasJson } from "../verification/providers/cerebras.js";
import { makeImageLoader } from "./verifier.images.js";
import { verifierIndexFromEnv } from "./verifier.index.js";
import { createVerifier, type Verifier } from "./verifier.service.js";
import { verifierPrefix, verifierStoreFromEnv } from "./verifier.store.js";

/**
 * Mini-app verifier routes, mounted at /api/v1/verifier.
 *
 * Organisers (admin):
 *   PUT  /:template/:version/events/:eventId            { options: [{ id, label: { en, hi }, description }] }
 *   POST /:template/:version/events/:eventId/publish    locks the options
 * Participants:
 *   GET  /:template/:version/events/:eventId/options    the published options
 *   POST /:template/:version/submissions                { meta, data }
 *   GET  /:template/:version/submissions/:participationId/:seqNum
 */

let verifier: Verifier | null | undefined;
export function getVerifier(): Verifier {
  if (verifier === undefined) {
    const store = verifierStoreFromEnv();
    verifier = store && cerebrasConfigured()
      ? createVerifier({
          store,
          index: verifierIndexFromEnv(),
          judge: async ({ system, user }) => {
            const out = await cerebrasJson<unknown>({ system, user, maxTokens: 3000 });
            return { value: out.value, model: out.model };
          },
          loadImage: makeImageLoader({
            store,
            publicBase: process.env.R2_PUBLIC_BASE_URL,
            prefix: verifierPrefix(),
            extraHosts: process.env.VERIFIER_IMAGE_HOSTS,
          }),
        })
      : null;
  }
  if (!verifier) throw new ApiError(503, "The verifier is not set up on this server (VERIFIER_R2_BUCKET or CEREBRAS_API_KEY missing).");
  return verifier;
}

const userIdOf = (req: Request): string => (req as any).user.userId;
const p = (req: Request, name: string) => String(req.params[name]);

const router: Router = Router();

router.put("/:template/:version/events/:eventId", requireAdmin, async (req: Request, res: Response) => {
  const dto = SaveEventSchema.parse(req.body);
  res.json({ success: true, data: await getVerifier().saveEvent(p(req, "template"), p(req, "version"), p(req, "eventId"), dto) });
});

router.post("/:template/:version/events/:eventId/publish", requireAdmin, async (req: Request, res: Response) => {
  res.json({ success: true, data: await getVerifier().publishEvent(p(req, "template"), p(req, "version"), p(req, "eventId")) });
});

router.get("/:template/:version/events/:eventId/options", requireAuth, async (req: Request, res: Response) => {
  res.json({ success: true, data: await getVerifier().options(p(req, "template"), p(req, "version"), p(req, "eventId")) });
});

router.post("/:template/:version/submissions", requireAuth, async (req: Request, res: Response) => {
  const envelope = SubmissionEnvelopeSchema.parse(req.body);
  const out = await getVerifier().submit(userIdOf(req), p(req, "template"), p(req, "version"), envelope);
  res.status(out.created ? 202 : 200).json({ success: true, data: out });
});

router.get("/:template/:version/events/:eventId/submissions/:participationId/:seqNum", requireAuth, async (req: Request, res: Response) => {
  const data = await getVerifier().status(
    userIdOf(req), p(req, "template"), p(req, "version"), p(req, "eventId"), p(req, "participationId"), Number(p(req, "seqNum")),
  );
  res.json({ success: true, data });
});

export default router;
