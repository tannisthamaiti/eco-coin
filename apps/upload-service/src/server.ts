import fs from "fs";
import http from "http";
import os from "os";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { complete, presign } from "./presign.js";
import { Fail, handleUpload, uploadInfo, type Deps } from "./upload.js";

/**
 * Routes: POST /v1/uploads (the file itself), POST /v1/uploads/presign and
 * POST /v1/uploads/{id}/complete (presigned PUT to R2, see presign.ts), GET /health.
 *
 * pm2 app `ecocoin-uploads` on 127.0.0.1:3011, public at
 * https://upload.escache.org/ecocoin/uploads/v1/uploads (nginx strips /ecocoin/uploads).
 *
 * R2 keys are read in place from R2_ENV_FILE (default ~/ecocoin/apps/api/.env, the same
 * ones the verifier trial was given), never copied. VERIFIER_R2_BUCKET and VERIFIER_PREFIX
 * must match the trial's, or the trial will not find the upload at submit time.
 */
function loadEnvFile(file: string) {
  let text = "";
  try { text = fs.readFileSync(file.replace(/^~(?=\/)/, os.homedir()), "utf-8"); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}
loadEnvFile(process.env.R2_ENV_FILE ?? "~/ecocoin/apps/api/.env");

const e = process.env;
const endpoint = e.R2_ENDPOINT || (e.R2_ACCOUNT_ID ? `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : "");
const accessKeyId = e.VERIFIER_R2_ACCESS_KEY_ID || e.R2_ACCESS_KEY_ID;
const secretAccessKey = e.VERIFIER_R2_SECRET_ACCESS_KEY || e.R2_SECRET_ACCESS_KEY;
const bucket = e.VERIFIER_R2_BUCKET || "barterwater-videos";
const rawPrefix = (e.VERIFIER_PREFIX ?? "verifier/").replace(/^\/+/, "");
const prefix = rawPrefix === "" || rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}/`;
const ORIGINS = (e.ALLOWED_ORIGINS ?? "https://eco-coin-contract.vercel.app,https://eco-coin-verifier-trial.vercel.app")
  .split(",").map((s) => s.trim()).filter(Boolean);

const deps: Deps | null = endpoint && accessKeyId && secretAccessKey ? {
  client: new S3Client({
    region: "auto", endpoint, credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  }),
  bucket, prefix, demoUploadsPerHour: Number(e.DEMO_UPLOADS_PER_HOUR ?? 30),
} : null;

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export const server = http.createServer(async (req, res) => {
  const origin = String(req.headers.origin ?? "");
  if (ORIGINS.includes(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-methods", "POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-max-age", "600");
  }
  const path = new URL(req.url ?? "/", "http://x").pathname.replace(/\/+$/, "");
  try {
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (path === "/health" && req.method === "GET") {
      if (!deps) return send(res, 503, { ok: false, bucket, prefix, message: "R2 keys not found" });
      // The verifier's records already sit under this prefix; seeing them confirms the
      // bucket and prefix match the trial's.
      const listed = await deps.client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix}uploads/`, MaxKeys: 1 }))
        .then((o) => (o.KeyCount ?? 0) > 0, () => null);
      return send(res, listed === null ? 503 : 200, { ok: listed !== null, bucket, prefix, verifierRecordsFound: listed });
    }
    if (path === "/v1/uploads" && req.method === "POST") {
      if (!deps) throw new Fail(503, "R2 is not set up for uploads.");
      const rec = await handleUpload(req, deps);
      console.log(`[upload] ${rec.uploadId} ${rec.kind} ${rec.mime} ${rec.bytes} bytes`);
      return send(res, 201, { success: true, data: uploadInfo(rec) });
    }
    if (path === "/v1/uploads/presign" && req.method === "POST") {
      if (!deps) throw new Fail(503, "R2 is not set up for uploads.");
      return send(res, 201, { success: true, data: await presign(req, deps) });
    }
    const done = path.match(/^\/v1\/uploads\/([^/]+)\/complete$/);
    if (done && req.method === "POST") {
      if (!deps) throw new Fail(503, "R2 is not set up for uploads.");
      const rec = await complete(done[1]!, deps);
      console.log(`[upload] ${rec.uploadId} completed ${rec.kind} ${rec.bytes} bytes`);
      return send(res, 200, { success: true, data: uploadInfo(rec) });
    }
    throw new Fail(404, "No such route.");
  } catch (err: any) {
    const status = err instanceof Fail ? err.statusCode : 500;
    if (status >= 500) console.error("[upload]", err);
    if (!res.headersSent) {
      res.setHeader("connection", "close");
      send(res, status, { statusCode: status, success: false, message: status >= 500 && !(err instanceof Fail) ? "Something went wrong." : err.message });
    }
  }
});
