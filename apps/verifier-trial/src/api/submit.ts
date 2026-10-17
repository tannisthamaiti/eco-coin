import { SubmissionEnvelopeSchema } from "@repo/shared";
import { TEMPLATE, TRIAL_USER, body, handler, send, setup } from "../common.js";

/**
 * Participant: submit, and wait for the verdict.
 *   POST /api/submit   { meta, data }
 *
 * On Vercel a function may be stopped once it has answered, so this waits for
 * the check to finish before answering (vercel.json allows 60 s). A repeated
 * submission returns the stored result at once.
 */
export default handler(["POST"], async (req, res) => {
  const { verifier } = setup();
  const envelope = SubmissionEnvelopeSchema.parse(await body(req));
  const version = envelope.meta.activityVersion;
  const first = await verifier.submit(TRIAL_USER, TEMPLATE, version, envelope);
  await verifier.idle();
  const result = await verifier.status(TRIAL_USER, TEMPLATE, version, envelope.meta.participationId, envelope.meta.seqNum);
  send(res, first.created ? 201 : 200, { created: first.created, ...result });
});
