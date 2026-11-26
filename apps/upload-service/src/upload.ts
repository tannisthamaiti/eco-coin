import crypto from "crypto";
import { Transform } from "stream";
import type { IncomingMessage } from "http";
import busboy from "busboy";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";

/**
 * POST /v1/uploads (contract v1, Tannistha 2026-11-26): multipart/form-data with one
 * field, `file`. The server takes the type from the part's Content-Type, counts the
 * bytes and computes the sha256 while streaming the file to R2, so nothing is held on
 * disk or in memory beyond a few 10 MB parts.
 *
 * The record it writes (`<prefix>uploads/<id>.json`) and the object key are the same
 * ones the verifier trial on Vercel reads at submit time (apps/verifier-trial/src/api/v1.ts),
 * so a submission there with this upload id works unchanged.
 */
export const MB = 1024 * 1024;
export const LIMITS = { photo: 5 * MB, video: 200 * MB } as const;
export const MIME: Record<string, { kind: "photo" | "video"; ext: string }> = {
  "image/jpeg": { kind: "photo", ext: "jpg" },
  "image/png": { kind: "photo", ext: "png" },
  "image/webp": { kind: "photo", ext: "webp" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/quicktime": { kind: "video", ext: "mov" },
  "video/3gpp": { kind: "video", ext: "3gp" },
};
export const DEMO_USER = "demo";

export class Fail extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

export type Deps = {
  client: S3Client;
  bucket: string;
  /** VERIFIER_PREFIX, e.g. "verifier/". */
  prefix: string;
  demoUploadsPerHour: number;
  now?: () => Date;
};

export type UploadRecord = {
  uploadId: string; owner: string; kind: "photo" | "video"; mime: string; bytes: number; sha256: string;
  key: string; status: "pending" | "ready"; createdAt: string;
};

export async function getJson(d: Deps, key: string): Promise<any | null> {
  try {
    const out = await d.client.send(new GetObjectCommand({ Bucket: d.bucket, Key: key }));
    return JSON.parse((await out.Body?.transformToString("utf-8")) ?? "null");
  } catch (err: any) {
    if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

export const putJson = (d: Deps, key: string, value: unknown) =>
  d.client.send(new PutObjectCommand({ Bucket: d.bucket, Key: key, Body: JSON.stringify(value), ContentType: "application/json" }));

/** Same hourly counter as the trial's, so the demo limit covers both routes. */
export async function takeDemoSlot(d: Deps, now: Date) {
  const key = `${d.prefix}ratelimit/demo-uploads/${now.toISOString().slice(0, 13)}.json`;
  const used = Number((await getJson(d, key))?.n) || 0;
  if (used >= d.demoUploadsPerHour) {
    throw new Fail(429, `The demo has used its ${d.demoUploadsPerHour} uploads for this hour. Try again later.`);
  }
  await putJson(d, key, { n: used + 1 });
}

export async function handleUpload(req: IncomingMessage, d: Deps) {
  const type = String(req.headers["content-type"] ?? "");
  if (!type.toLowerCase().startsWith("multipart/form-data")) {
    throw new Fail(422, "Send multipart/form-data with one field, file.");
  }
  const declared = Number(req.headers["content-length"] ?? 0);
  if (declared > LIMITS.video + MB) throw new Fail(400, `file is over ${LIMITS.video / MB} MB`);

  const now = (d.now ?? (() => new Date()))();
  const user = DEMO_USER;

  return await new Promise<UploadRecord>((resolve, reject) => {
    let settled = false;
    let sawFile = false;
    let work: Promise<UploadRecord> | null = null;
    const done = (err: unknown, rec?: UploadRecord) => {
      if (settled) return;
      settled = true;
      if (err) {
        req.unpipe(bb);
        req.resume(); // drain the rest so the reply can be sent
        reject(err);
      } else resolve(rec!);
    };

    const bb = busboy({ headers: req.headers, limits: { files: 1, fields: 0, fileSize: LIMITS.video + 1 } });
    const onlyFile = () => done(new Fail(400, "Send only one field, file. Type, size and sha256 are worked out by the server."));
    bb.on("field", onlyFile);
    bb.on("fieldsLimit", onlyFile);
    bb.on("filesLimit", () => done(new Fail(400, "Send only one file.")));
    bb.on("error", () => done(new Fail(400, "The body is not valid form data.")));
    bb.on("file", (name, stream, info) => {
      sawFile = true;
      if (name !== "file") { stream.resume(); return done(new Fail(400, "The form field must be called file.")); }
      const mime = (info.mimeType || "").split(";")[0]!.trim().toLowerCase();
      const t = MIME[mime];
      if (!t) {
        stream.resume();
        return done(new Fail(400, `file must be one of ${Object.keys(MIME).join(", ")} (its Content-Type was ${mime || "empty"})`));
      }
      const limit = LIMITS[t.kind];
      const hash = crypto.createHash("sha256");
      let size = 0;
      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          size += chunk.length;
          if (size > limit) return cb(new Fail(400, `${t.kind} is over ${limit / MB} MB`));
          hash.update(chunk);
          cb(null, chunk);
        },
      });
      stream.on("error", (e) => meter.destroy(e));
      stream.pipe(meter);

      const uploadId = `up_${crypto.randomBytes(12).toString("hex")}`;
      const folder = t.kind === "video" ? "videos" : "photos";
      const key = `${d.prefix}${folder}/${user}/${now.toISOString().slice(0, 10)}/${uploadId}.${t.ext}`;
      work = (async () => {
        if (user === DEMO_USER) await takeDemoSlot(d, now);
        const up = new Upload({
          client: d.client,
          params: { Bucket: d.bucket, Key: key, Body: meter, ContentType: mime },
          partSize: 10 * MB,
          queueSize: 2,
          leavePartsOnError: false,
        });
        let meterError: unknown = null;
        meter.on("error", (e) => { meterError = e; up.abort().catch(() => {}); });
        try {
          await up.done();
        } catch (e) {
          throw meterError ?? e;
        }
        if (meterError) throw meterError;
        if (size === 0) throw new Fail(400, "file is empty");
        const rec: UploadRecord = { uploadId, owner: user, kind: t.kind, mime, bytes: size, sha256: hash.digest("hex"),
          key, status: "ready", createdAt: now.toISOString() };
        await putJson(d, `${d.prefix}uploads/${uploadId}.json`, rec);
        return rec;
      })();
      work.then((rec) => done(null, rec), (e) => done(e));
    });
    bb.on("close", () => { if (!sawFile) done(new Fail(422, "file: Field required")); });
    req.pipe(bb);
  });
}

/** The UploadInfo shape of contract v1. */
export function uploadInfo(rec: UploadRecord) {
  return { uploadId: rec.uploadId, kind: rec.kind, status: rec.status, mime: rec.mime, bytes: rec.bytes,
    sha256: rec.sha256, probe: null, rejectReason: null };
}
