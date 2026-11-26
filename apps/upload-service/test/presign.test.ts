// Runs against an S3-compatible server at S3_TEST_ENDPOINT (e.g. `moto_server -p 5055`).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { before, test } from "node:test";
import { CreateBucketCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { complete, presign } from "../src/presign.js";
import { Fail, MB, type Deps } from "../src/upload.js";
import { Readable } from "node:stream";

const endpoint = process.env.S3_TEST_ENDPOINT;
const client = new S3Client({ region: "us-east-1", endpoint, forcePathStyle: true, credentials: { accessKeyId: "x", secretAccessKey: "x" } });
const deps: Deps = { client, bucket: `p-${crypto.randomBytes(4).toString("hex")}`, prefix: "verifier/", demoUploadsPerHour: 1000 };
const opts = { skip: !endpoint && "set S3_TEST_ENDPOINT" };
before(async () => { if (endpoint) await client.send(new CreateBucketCommand({ Bucket: deps.bucket })); });

function req(body: string, type: string) {
  const r: any = Readable.from([Buffer.from(body)]);
  r.headers = { "content-type": type };
  return r;
}
const formReq = (fields: Record<string, string>) => req(new URLSearchParams(fields).toString(), "application/x-www-form-urlencoded");
const status = async (p: Promise<unknown>) => { try { await p; return 0; } catch (e) { return e instanceof Fail ? e.statusCode : -1; } };

test("presign, PUT, complete: ready record with server-computed size and sha256", opts, async () => {
  const plan = await presign(formReq({ mime: "video/mp4" }), deps);
  assert.equal(plan.method, "PUT"); assert.equal(plan.headers["Content-Type"], "video/mp4"); assert.equal(plan.status, "pending");
  assert.equal(await status(complete(plan.uploadId, deps)), 409); // nothing PUT yet
  const data = crypto.randomBytes(12 * MB);
  const put = await fetch(plan.url, { method: "PUT", body: data, headers: plan.headers });
  assert.equal(put.status, 200);
  const rec = await complete(plan.uploadId, deps);
  assert.equal(rec.status, "ready"); assert.equal(rec.bytes, data.length);
  assert.equal(rec.sha256, crypto.createHash("sha256").update(data).digest("hex"));
  const stored = JSON.parse(await (await client.send(new GetObjectCommand({ Bucket: deps.bucket, Key: `verifier/uploads/${plan.uploadId}.json` }))).Body!.transformToString());
  assert.equal(stored.status, "ready"); assert.equal(stored.owner, "demo");
  assert.equal((await complete(plan.uploadId, deps)).sha256, rec.sha256); // complete again is fine
});

test("oversize photo is deleted at complete", opts, async () => {
  const plan = await presign(formReq({ mime: "image/jpeg" }), deps);
  await fetch(plan.url, { method: "PUT", body: new Uint8Array(5 * MB + 1), headers: plan.headers });
  assert.equal(await status(complete(plan.uploadId, deps)), 400);
  const gone = await client.send(new HeadObjectCommand({ Bucket: deps.bucket, Key: `verifier/photos/demo/${new Date().toISOString().slice(0, 10)}/${plan.uploadId}.jpg` })).then(() => false, () => true);
  assert.ok(gone);
});

test("presign rejects bad or missing mime, unknown ids 404", opts, async () => {
  assert.equal(await status(presign(formReq({ mime: "image/svg+xml" }), deps)), 400);
  assert.equal(await status(presign(formReq({}), deps)), 422);
  assert.equal(await status(complete("up_" + "0".repeat(24), deps)), 404);
  assert.equal(await status(complete("../x", deps)), 404);
});
