import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index";
const id = "up_0123456789abcdef01234567";
const files: Record<string, string> = {};
(globalThis as any).fetch = async (url: string, init: any) => {
  const u = new URL(url); const key = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
  if (u.searchParams.get("list-type")) { const p = u.searchParams.get("prefix")!; const ks = Object.keys(files).filter(k => k.startsWith(p)); return new Response(`<KeyCount>${ks.length}</KeyCount>` + ks.map(k => `<Key>${k}</Key>`).join("")); }
  if ((init?.method ?? "GET") === "GET" || init?.method === "HEAD") return key in files ? new Response(files[key]) : new Response("", { status: 404 });
  return new Response("");
};
const env: any = { BUCKET_NAME: "b", VERIFIER_PREFIX: "verifier/", ALLOWED_ORIGINS: "", R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s" };
const get = async () => (await (await worker.fetch(new Request(`https://w/v1/uploads/${id}/check`), env)).json()) as any;
test("check states", async () => {
  assert.equal((await get()).statusCode, 404);
  files[`verifier/uploads/${id}.json`] = JSON.stringify({ uploadId: id, owner: "demo" });
  assert.equal((await get()).data.state, "queued");
  files[`verifier/external/upload-checks/leases/${id}/1.json`] = JSON.stringify({ claimedAt: new Date().toISOString(), token: "t" });
  assert.equal((await get()).data.state, "checking");
  files[`verifier/external/upload-checks/results/${id}.json`] = JSON.stringify({ classification: { class: "paani" } });
  const d = (await get()).data; assert.equal(d.state, "done"); assert.equal(d.result.classification.class, "paani");
});
