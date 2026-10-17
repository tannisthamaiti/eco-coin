import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { R2RecitationStore, setRecitationStore } from "../../api/src/modules/recitation/recitation.store.js";
import { setRecitationDeps } from "../../api/src/modules/recitation/services/recitation.service.js";
import { verifierPrefix, verifierR2FromEnv } from "../../api/src/modules/verifier/verifier.store.js";

/**
 * Paani Baawni recitation on the Vercel trial. Same recitation code as the API
 * (apps/api/src/modules/recitation), wired to the trial's R2 folder:
 *
 *   <prefix>recitation/...        attempts, results, decisions (JSON, written once)
 *   <prefix>videos/<user>/...     the clips, uploaded through /api/video-upload
 *
 * The public domain blocks the trial's folder, so the Hetzner checker and the
 * officers get short-lived signed links to the clips, never the public address.
 */
let ready = false;

export function setupRecitation() {
  if (ready) return;
  const r2 = verifierR2FromEnv();
  if (!r2) throw Object.assign(new Error("R2 is not set up for the trial."), { statusCode: 503 });
  const prefix = verifierPrefix();
  setRecitationStore(new R2RecitationStore(r2, `${prefix}recitation/`));
  setRecitationDeps({
    videoPrefix: (userId) => `${prefix}videos/${userId}/`,
    // 6 hours: long enough for the worker to download every clip of an attempt, or an officer to listen.
    clipUrl: (key) => getSignedUrl(r2.client, new GetObjectCommand({ Bucket: r2.bucket, Key: key }), { expiresIn: 6 * 3600 }),
  });
  ready = true;
}
