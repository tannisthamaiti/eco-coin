// Runs against an S3-compatible server at S3_TEST_ENDPOINT (e.g. `moto_server -p 5055`).
// Skipped when it is not set.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";
import { CreateBucketCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Fail, handleUpload, MB, uploadInfo, type Deps } from "../src/upload.js";

const endpoint = process.env.S3_TEST_ENDPOINT;
const client = new S3Client({ region: "us-east-1", endpoint, forcePathStyle: true,
  credentials: { accessKeyId: "x", secretAccessKey: "x" } });
const deps: Deps = { client, bucket: `t-${crypto.randomBytes(4).toString("hex")}`, prefix: "verifier/", demoUploadsPerHour: 1000 };
let base = "";
let server: http.Server;

before(async () => {
  if (!endpoint) return;
  await client.send(new CreateBucketCommand({ Bucket: deps.bucket })).catch(() => {});
  server = http.createServer(async (req, res) => {
    try {
      const rec = await handleUpload(req, deps);
      res.writeHead(201).end(JSON.stringify({ success: true, data: uploadInfo(rec) }));
    } catch (e: any) {
      const s = e instanceof Fail ? e.statusCode : 500;
      res.writeHead(s, { connection: "close" }).end(JSON.stringify({ statusCode: s, success: false, message: e.message }));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
after(() => server?.close());

function form(fields: [string, Blob | string, string?][]) {
  const f = new FormData();
  for (const [k, v, name] of fields) typeof v === "string" ? f.append(k, v) : f.append(k, v, name);
  return f;
}
const post = (body: BodyInit, headers?: Record<string, string>) => fetch(base, { method: "POST", body, headers });
const opts = { skip: !endpoint && "set S3_TEST_ENDPOINT" };

test("photo: one field, server works out type, size, sha256 and stores record + object", opts, async () => {
  const data = crypto.randomBytes(300_000);
  const r = await post(form([["file", new Blob([data], { type: "image/jpeg" }), "tree.jpg"]]));
  assert.equal(r.status, 201, await r.clone().text());
  const d = (await r.json()).data;
  assert.equal(d.kind, "photo"); assert.equal(d.status, "ready"); assert.equal(d.bytes, data.length);
  assert.equal(d.sha256, crypto.createHash("sha256").update(data).digest("hex"));
  const rec = JSON.parse(await (await client.send(new GetObjectCommand({ Bucket: deps.bucket, Key: `verifier/uploads/${d.uploadId}.json` }))).Body!.transformToString());
  assert.equal(rec.owner, "demo"); assert.match(rec.key, /^verifier\/photos\/demo\/\d{4}-\d\d-\d\d\/up_[0-9a-f]{24}\.jpg$/);
  const head = await client.send(new HeadObjectCommand({ Bucket: deps.bucket, Key: rec.key }));
  assert.equal(head.ContentLength, data.length); assert.equal(head.ContentType, "image/jpeg");
});

test("video over 10 MB goes up in parts", opts, async () => {
  const data = crypto.randomBytes(23 * MB);
  const r = await post(form([["file", new Blob([data], { type: "video/mp4" }), "paani.mp4"]]));
  assert.equal(r.status, 201, await r.clone().text());
  const d = (await r.json()).data;
  assert.equal(d.kind, "video"); assert.equal(d.bytes, data.length);
  assert.equal(d.sha256, crypto.createHash("sha256").update(data).digest("hex"));
});

test("rejects wrong type, oversize photo, extra fields, JSON", opts, async () => {
  assert.equal((await post(form([["file", new Blob(["<svg/>"], { type: "image/svg+xml" }), "a.svg"]]))).status, 400);
  assert.equal((await post(form([["file", new Blob([new Uint8Array(5 * MB + 1)], { type: "image/png" }), "a.png"]]))).status, 400);
  assert.equal((await post(form([["kind", "photo"], ["file", new Blob(["x"], { type: "image/png" }), "a.png"]]))).status, 400);
  assert.equal((await post(form([["file", new Blob([], { type: "image/png" }), "a.png"]]))).status, 400);
  assert.equal((await post(JSON.stringify({ kind: "photo" }), { "content-type": "application/json" })).status, 422);
});

test("demo hourly limit", opts, async () => {
  deps.demoUploadsPerHour = 7;
  let last = 0;
  for (let i = 0; i < 4; i++) last = (await post(form([["file", new Blob(["x"], { type: "image/webp" }), "a.webp"]]))).status;
  assert.equal(last, 429);
});
