import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index";
const files: Record<string, string> = {};
(globalThis as any).fetch = async (url: string, init: any) => {
  const u = new URL(url); const key = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
  const method = init?.method ?? "GET";
  if (method === "PUT") { files[key] = String(init.body); return new Response(""); }
  if (!(key in files)) return new Response("", { status: 404 });
  return new Response(files[key]);
};
const env: any = { BUCKET_NAME: "b", VERIFIER_PREFIX: "verifier/", ALLOWED_ORIGINS: "", DEMO_UPLOADS_PER_HOUR: "99",
  R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" };
const presign = async (path: string, body: Record<string, string>) => {
  const r = await worker.fetch(new Request(`https://w${path}`, { method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json" } }), env);
  return { status: r.status, body: await r.json() as any };
};
const check = async (id: string) => ((await (await worker.fetch(new Request(`https://w/v1/uploads/${id}/check`), env)).json()) as any).data;

test("presign/account keeps the account number on the record and in /check", async () => {
  const r = await presign("/v1/uploads/presign/account", { mime: "video/mp4", accountNumber: "ACC-0042" });
  assert.equal(r.status, 201);
  const { uploadId, accountNumber, url } = r.body.data;
  assert.match(uploadId, /^up_[0-9a-f]{24}$/); assert.equal(accountNumber, "ACC-0042"); assert.match(url, /X-Amz-Signature/);
  const rec = JSON.parse(files[`verifier/uploads/${uploadId}.json`]);
  assert.equal(rec.accountNumber, "ACC-0042"); assert.match(rec.key, /^verifier\/videos\/ACC-0042\/\d{4}-\d{2}-\d{2}\/up_[0-9a-f]{24}\.mp4$/);
  const c = await check(uploadId);
  assert.equal(c.state, "queued"); assert.equal(c.accountNumber, "ACC-0042");
  files[`verifier/external/upload-checks/results/${uploadId}.json`] = JSON.stringify({ classification: { class: "tree" } });
  assert.equal((await check(uploadId)).accountNumber, "ACC-0042");
});

test("presign/account needs a valid account number; optional on plain presign", async () => {
  assert.equal((await presign("/v1/uploads/presign/account", { mime: "video/mp4" })).status, 422);
  assert.equal((await presign("/v1/uploads/presign/account", { mime: "video/mp4", accountNumber: "a b/../c" })).status, 400);
  const p = await presign("/v1/uploads/presign", { mime: "video/mp4" });
  assert.equal(p.status, 201); assert.equal(p.body.data.accountNumber, undefined);
  assert.equal((await check(p.body.data.uploadId)).accountNumber, undefined);
  assert.match(JSON.parse(files[`verifier/uploads/${p.body.data.uploadId}.json`]).key, /^verifier\/videos\/demo\//);
  const o = await presign("/v1/uploads/presign", { mime: "video/mp4", accountNumber: "ACC-7" });
  assert.equal(o.status, 201); assert.equal(o.body.data.accountNumber, "ACC-7");
  assert.match(JSON.parse(files[`verifier/uploads/${o.body.data.uploadId}.json`]).key, /^verifier\/videos\/ACC-7\//);
  assert.equal((await presign("/v1/uploads/presign", { mime: "video/mp4", accountNumber: "a b" })).status, 400);
});
