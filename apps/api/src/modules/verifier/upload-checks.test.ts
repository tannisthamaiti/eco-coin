import assert from "node:assert/strict";
import { test } from "@jest/globals";
import { createUploadChecks } from "./upload-checks.js";
import { MemoryVerifierStore } from "./verifier.store.js";


const id = "up_0123456789abcdef01234567";
const stanzas = (heard: number, weak: number, total = 29) =>
  Array.from({ length: total }, (_, i) => ({ index: i + 1, status: i < heard ? "heard" : i < heard + weak ? "weak" : "missed" }));
const result = (jobId: string, per: any[], extra: any = {}) => ({ contractVersion: "1", jobId, status: "completed",
  model: { id: "paani-mms-fa-int8", version: "1" },
  result: { suggestedOutcome: "PASS", score: 0, reasons: [{ code: "X", text: { en: "r" } }], flags: [],
    metrics: { kind: "recitation", stanzasTotal: per.length, inOrder: true, perStanza: per, ...extra } } });

async function run(per: any[] | "noaudio") {
  const store = new MemoryVerifierStore();
  store.files.set(`uploads/${id}.json`, JSON.stringify({ uploadId: id, status: "ready" }));
  const uc = createUploadChecks({ store, clipUrl: async (k) => `https://signed/${k}` });
  assert.equal((await uc.status(id)).state, "queued");
  store.files.set(`external/upload-checks/queue/20261128095958123-${id}.json`, JSON.stringify({ uploadId: id, key: `videos/demo/d/${id}.mp4` }));
  const job: any = await uc.claim();
  assert.equal(job.jobId, `${id}:ml.classify`);
  assert.equal(job.request.evidence[0].url, `https://signed/videos/demo/d/${id}.mp4`);
  assert.equal((await uc.status(id)).state, "checking");
  assert.equal(await uc.claim(), null); // leased
  await uc.heartbeat(job.jobId, job.leaseToken);
  const r: any = per === "noaudio"
    ? { ...result(job.jobId, []), result: { ...result(job.jobId, []).result, flags: ["NO_AUDIO_TRACK"] } }
    : result(job.jobId, per);
  await uc.finish(job.jobId, job.leaseToken, r);
  const s: any = await uc.status(id);
  assert.equal(s.state, "done");
  assert.equal((await store.list("external/upload-checks/queue/")).length, 0);
  assert.equal(JSON.parse(String(store.files.get(`uploads/${id}.json`))).classification, s.result.classification.class);
  assert.deepEqual(await uc.finish(job.jobId, job.leaseToken, r), { jobId: job.jobId, status: "done", duplicate: true });
  return s.result;
}

test("no sound -> tree", async () => { const r = await run("noaudio"); assert.equal(r.classification.class, "tree"); assert.equal(r.paani, null); });
test("nothing heard -> tree", async () => { const r = await run(stanzas(0, 2)); assert.equal(r.classification.class, "tree"); });
test("a little heard -> unsure", async () => { assert.equal((await run(stanzas(2, 3))).classification.class, "unsure"); });
test("full recital -> paani PASS", async () => { const r = await run(stanzas(25, 2)); assert.equal(r.classification.class, "paani"); assert.equal(r.paani.result, "PASS"); });
test("half recital -> paani UNCERTAIN", async () => { assert.equal((await run(stanzas(15, 0))).paani.result, "UNCERTAIN"); });
test("short recital -> paani FAIL", async () => { assert.equal((await run(stanzas(5, 0))).paani.result, "FAIL"); });

test("a retryable error puts it back in the queue", async () => {
  const store = new MemoryVerifierStore();
  store.files.set(`external/upload-checks/queue/1-${id}.json`, JSON.stringify({ uploadId: id, key: `videos/x/${id}.mp4` }));
  const uc = createUploadChecks({ store, clipUrl: async (k) => k });
  const a: any = await uc.claim();
  const out = await uc.finish(a.jobId, a.leaseToken, { contractVersion: "1", jobId: a.jobId, status: "retryable_error",
    model: { id: "m", version: "1" }, error: { code: "TIMEOUT", message: "t" } } as any);
  assert.equal(out.status, "requeued");
  const b: any = await uc.claim();
  assert.equal(b.attempt, 2);
  await assert.rejects(uc.finish(a.jobId, a.leaseToken, result(a.jobId, stanzas(20, 0)) as any)); // old lease
});
