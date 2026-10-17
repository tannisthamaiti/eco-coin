import { SubmissionEnvelopeSchema } from "@repo/shared";
import { TEMPLATE, body, handler, send, setup, takeCheckSlot, userIdOf } from "../common.js";

/**
 * Participant: submit, and wait for the verdict.
 *   POST /api/submit   { meta, data }
 *
 * On Vercel a function may be stopped once it has answered, so this waits for
 * the check to finish before answering (vercel.json allows 60 s). A repeated
 * submission returns the stored result at once and does not use a check slot.
 */
export default handler(["POST"], "login", async (req, res, ctx) => {
  const { verifier, store } = setup();
  const envelope = SubmissionEnvelopeSchema.parse(await body(req));
  const version = envelope.meta.activityVersion;
  const user = userIdOf(ctx);
  const existing = await verifier
    .status(user, TEMPLATE, version, envelope.meta.eventId, envelope.meta.participationId, envelope.meta.seqNum)
    .catch(() => null);
  if (!existing) await takeCheckSlot(store, user, ctx.session!.role);
  const first = await verifier.submit(user, TEMPLATE, version, envelope);
  await verifier.idle();
  const result = await verifier.status(user, TEMPLATE, version, envelope.meta.eventId, envelope.meta.participationId, envelope.meta.seqNum);
  send(res, first.created ? 201 : 200, { created: first.created, ...result });
});
