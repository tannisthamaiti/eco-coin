import crypto from "crypto";
import { verifierPrefix } from "../../../api/src/modules/verifier/verifier.store.js";
import { handler, send, setup, userIdOf, type Req } from "../common.js";

/**
 * POST /api/video   raw video bytes (Content-Type video/mp4, video/quicktime or video/webm)  ->  { url }
 *
 * Keeps the original clip as evidence. The check itself uses frames the page
 * takes from the video (sent through /api/upload), because the vision model
 * reads images, not video. Vercel accepts request bodies up to 4.5 MB; a 30 s
 * clip recorded at the app's 1 Mbps cap is about 3.75 MB.
 */
const MAX_BYTES = 4.4 * 1024 * 1024;
const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

async function rawBody(req: Req): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body, "binary");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BYTES) break;
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

export default handler(["POST"], "login", async (req, res, ctx) => {
  const { store } = setup();
  const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  const ext = EXT[type];
  if (!ext) return send(res, 415, { message: "Send an mp4, mov or webm video." });
  const bytes = await rawBody(req);
  if (bytes.length === 0) return send(res, 400, { message: "The video was empty." });
  if (bytes.length > MAX_BYTES) return send(res, 413, { message: "The video is larger than 4.4 MB; its frames are still checked." });
  const key = `videos/${userIdOf(ctx)}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  await store.put(key, bytes, type);
  const base = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  send(res, 201, { url: `${base}/${verifierPrefix()}${key}` });
});
