import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import worker from "../src/index";
const id = "up_0123456789abcdef01234567";
const files: Record<string, string> = {};
(globalThis as any).fetch = async (url: string, init: any) => {
  const u = new URL(url); const key = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
  const method = init?.method ?? "GET";
  if (u.searchParams.get("list-type")) {
    const p = u.searchParams.get("prefix")!; const ks = Object.keys(files).filter(k => k.startsWith(p));
    return new Response(`<KeyCount>${ks.length}</KeyCount>` + ks.map(k => `<Key>${k}</Key>`).join(""));
  }
  if (method === "PUT") { files[key] = String(init.body); return new Response(""); }
  if (method === "DELETE") { delete files[key]; return new Response(""); }
  if (!(key in files)) return new Response("", { status: 404 });
  return method === "HEAD" ? new Response(null, { headers: { "content-length": String(files[key].length) } }) : new Response(files[key]);
};
const SECRET = "x".repeat(40);
const env: any = { BUCKET_NAME: "b", VERIFIER_PREFIX: "verifier/", ALLOWED_ORIGINS: "", R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", ML_WORKER_SECRET: SECRET };
const post = async (path: string, body: any, secret = SECRET) => {
  const raw = JSON.stringify(body); const t = Math.floor(Date.now() / 1000);
  const sig = `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
  const r = await worker.fetch(new Request(`https://w${path}`, { method: "POST", body: raw, headers: { "x-tapatap-signature": sig } }), env);
  return { status: r.status, body: r.status === 204 ? null : await r.json() as any };
};
const check = async () => ((await (await worker.fetch(new Request(`https://w/v1/uploads/${id}/check`), env)).json()) as any).data;
test("R2 event -> claim -> heartbeat -> result -> check", async () => {
  files[`verifier/uploads/${id}.json`] = JSON.stringify({ uploadId: id, owner: "demo" });
  await worker.queue({ messages: [{ body: { action: "PutObject", object: { key: `verifier/videos/demo/d/${id}.mp4`, size: 9 } }, ack() {}, retry() { throw new Error("retry"); } }] }, env);
  assert.equal((await check()).state, "queued");
  assert.equal((await post("/ml/v1/jobs/claim", { kinds: ["classify"] }, "y".repeat(40))).status, 401);
  assert.equal((await post("/ml/v1/jobs/claim", { kinds: ["recitation"] })).status, 204);
  const c = await post("/ml/v1/jobs/claim", { kinds: ["classify"], max: 1 });
  const job = c.body.data.jobs[0];
  assert.equal(job.jobId, `${id}:ml.classify`);
  assert.match(job.request.evidence[0].url, /X-Amz-Signature/);
  assert.equal((await check()).state, "checking");
  assert.equal((await post("/ml/v1/jobs/claim", { kinds: ["classify"] })).status, 204);
  assert.equal((await post(`/ml/v1/jobs/${job.jobId}/heartbeat`, { leaseToken: job.leaseToken })).status, 200);
  assert.equal((await post(`/ml/v1/jobs/${job.jobId}/heartbeat`, { leaseToken: "nope" })).status, 409);
  const per = Array.from({ length: 29 }, (_, i) => ({ index: i + 1, status: i < 25 ? "heard" : "missed" }));
  const result = { contractVersion: "1", jobId: job.jobId, status: "completed", model: { id: "paani-mms-fa-int8", version: "1" },
    result: { flags: [], reasons: [{ text: { en: "25 of 29" } }], metrics: { kind: "recitation", inOrder: true, perStanza: per } } };
  const f = await post(`/ml/v1/jobs/${job.jobId}/result`, { leaseToken: job.leaseToken, result });
  assert.equal(f.body.data.status, "done");
  const d = await check();
  assert.equal(d.state, "done"); assert.equal(d.result.classification.class, "paani"); assert.equal(d.result.paani.result, "PASS");
  assert.equal(Object.keys(files).filter(k => k.includes("/queue/")).length, 0);
  assert.equal((await post(`/ml/v1/jobs/${job.jobId}/result`, { leaseToken: job.leaseToken, result })).body.data.duplicate, true);
});

test("a silent video is tree, with hel1's tree check attached", async () => {
  const id2 = "up_aaaaaaaaaaaaaaaaaaaaaaaa";
  files[`verifier/uploads/${id2}.json`] = JSON.stringify({ uploadId: id2, owner: "demo" });
  await worker.queue({ messages: [{ body: { action: "PutObject", object: { key: `verifier/videos/demo/d/${id2}.mp4`, size: 9 } }, ack() {}, retry() { throw new Error("retry"); } }] }, env);
  const job = (await post("/ml/v1/jobs/claim", { kinds: ["classify"] })).body.data.jobs[0];
  assert.equal(job.jobId, `${id2}:ml.classify`);
  const tree = { result: "PASS", score: 0.8, count: 2, reasons: ["Two saplings in fresh soil."], findings: [], species: "Neem", speciesConfidence: 0.7, samePlant: true, samePlantNote: "same", model: "qwen-3.8-27b", frames: 4 };
  const result = { contractVersion: "1", jobId: job.jobId, status: "completed", model: { id: "paani-mms-fa-int8", version: "1" },
    result: { flags: ["NO_AUDIO_TRACK"], reasons: [{ text: { en: "no sound" } }], metrics: { kind: "recitation", perStanza: [], tree } } };
  await post(`/ml/v1/jobs/${job.jobId}/result`, { leaseToken: job.leaseToken, result });
  const r = await (await worker.fetch(new Request(`https://w/v1/uploads/${id2}/check`), env)).json() as any;
  assert.equal(r.data.result.classification.class, "tree");
  assert.equal(r.data.result.tree.result, "PASS");
  assert.equal(r.data.result.tree.count, 2); assert.equal(r.data.result.tree.species, "Neem"); assert.equal(r.data.result.tree.samePlant, true);
  assert.equal(r.data.result.paani, null);
});

test("an account's second video is compared with its first", async () => {
  const a1 = "up_bbbbbbbbbbbbbbbbbbbbbbbb", a2 = "up_cccccccccccccccccccccccc";
  for (const id of [a1, a2]) files[`verifier/uploads/${id}.json`] = JSON.stringify({ uploadId: id, owner: "demo", accountNumber: "ACC-42" });
  const run = async (id: string, hashes: string[]) => {
    await worker.queue({ messages: [{ body: { action: "PutObject", object: { key: `verifier/videos/demo/d/${id}.mp4` } }, ack() {}, retry() { throw new Error("retry"); } }] }, env);
    const job = (await post("/ml/v1/jobs/claim", { kinds: ["classify"] })).body.data.jobs[0];
    const tree = { result: "PASS", count: 1, hashes, frameUploaded: true, reusedUploadId: hashes[0] === "ffff" ? a1 : null, reuseBits: 0,
      samePlaceAsBefore: true, samePlaceNote: "Same wall.", comparedWith: 1,
      growth: "grown", growthNote: "Taller against the stake.", growthComparedWith: a1, daysSinceCompared: 0 };
    const result = { contractVersion: "1", jobId: job.jobId, status: "completed", model: { id: "m", version: "1" },
      result: { flags: ["NO_AUDIO_TRACK"], reasons: [], metrics: { kind: "recitation", perStanza: [], tree } } };
    await post(`/ml/v1/jobs/${job.jobId}/result`, { leaseToken: job.leaseToken, result });
    return job;
  };
  const j1 = await run(a1, ["ffff"]);
  assert.equal(j1.request.task.compare.accountNumber, "ACC-42");
  assert.deepEqual(j1.request.task.compare.past, []);
  assert.match(j1.request.task.compare.frameUpload.url, /X-Amz-Signature/);
  const j2 = await run(a2, ["ffff"]);
  assert.equal(j2.request.task.compare.past.length, 1);
  assert.equal(j2.request.task.compare.past[0].uploadId, a1);
  assert.deepEqual(j2.request.task.compare.past[0].hashes, ["ffff"]);
  assert.match(j2.request.task.compare.past[0].frameUrl, /frames\/ACC-42\//);
  assert.match(j2.request.task.compare.past[0].at, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(j2.request.task.compare.now, /^\d{4}-\d{2}-\d{2}T/);
  const r = await (await worker.fetch(new Request(`https://w/v1/uploads/${a2}/check`), env)).json() as any;
  assert.equal(r.data.result.tree.reusedUploadId, a1);
  assert.equal(r.data.result.tree.samePlaceAsBefore, true);
  assert.equal(r.data.result.tree.growth, "grown"); assert.equal(r.data.result.tree.growthComparedWith, a1);
  assert.equal(r.data.result.tree.hashes, undefined);
});
