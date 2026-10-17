import crypto from "crypto";
import { verifierPrefix } from "../../../api/src/modules/verifier/verifier.store.js";
import { body, handler, send, setup, userIdOf } from "../common.js";

const MAX_BYTES = 1.5 * 1024 * 1024;

/**
 * POST /api/upload   { dataUrl: "data:image/jpeg;base64,..." }  ->  { url }
 * The page shrinks the photo to a JPEG under about 1 MB before sending it.
 * Stored in the verifier's R2 folder, under the user's name; the verifier
 * reads it back privately (the public domain blocks that folder).
 */
export default handler(["POST"], "login", async (req, res, ctx) => {
  const { store } = setup();
  const { dataUrl } = await body<{ dataUrl?: string }>(req);
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "");
  if (!m) return send(res, 400, { message: "Send the photo as a JPEG data URL." });
  const bytes = Buffer.from(m[1]!, "base64");
  if (bytes.length > MAX_BYTES) return send(res, 413, { message: "The photo is larger than 1.5 MB after shrinking." });
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return send(res, 400, { message: "That is not a JPEG photo." });
  const key = `photos/${userIdOf(ctx)}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
  await store.put(key, bytes, "image/jpeg");
  const base = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  send(res, 201, { url: `${base}/${verifierPrefix()}${key}` });
});
