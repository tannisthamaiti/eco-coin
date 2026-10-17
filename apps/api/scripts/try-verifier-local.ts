/**
 * Runs one real check locally: the verifier code, the tree_plantation v1 master
 * prompt, the example event options, the real Cerebras model, and local frame
 * files standing in for uploaded photos. Nothing is written to R2 or Supabase.
 *
 *   CEREBRAS_API_KEY=... tsx scripts/try-verifier-local.ts <optionId> <treeCount> <species> <frame.jpg>...
 */
import fs from "fs";
import path from "path";
import { buildCatalog } from "../src/modules/verifier/verifier.catalog-build.js";
import { cerebrasJson } from "../src/modules/verification/providers/cerebras.js";
import { createVerifier } from "../src/modules/verifier/verifier.service.js";
import { MemoryVerifierStore } from "../src/modules/verifier/verifier.store.js";

const [optionId, treeCount, species, ...frames] = process.argv.slice(2);
const dir = path.resolve("verifier-catalog/tree_plantation/v1");
const store = new MemoryVerifierStore();
const { prefix, files, index } = buildCatalog(dir);
for (const f of files) await store.put(`${prefix}${f.name}`, f.text);
await store.put(`${prefix}index.json`, JSON.stringify(index));
const photoUrls: string[] = [];
for (const [i, f] of frames.entries()) {
  await store.put(`photos/local/${i}.jpg`, fs.readFileSync(f!));
  photoUrls.push(`local:photos/local/${i}.jpg`);
}

const v = createVerifier({
  store,
  judge: async ({ system, user }) => {
    const t0 = Date.now();
    const out = await cerebrasJson<unknown>({ system, user, maxTokens: 3000 });
    console.log(`model answered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return { value: out.value, model: out.model };
  },
  loadImage: async (url) => (url.startsWith("local:") ? store.getBytes(url.slice(6)) : null),
});
await v.saveEvent("tree_plantation", "v1", "local-test", JSON.parse(fs.readFileSync(path.join(dir, "example-event.json"), "utf-8")));
await v.publishEvent("tree_plantation", "v1", "local-test");
await v.submit("local-user", "tree_plantation", "v1", {
  meta: { eventId: "local-test", activityVersion: "v1", participationId: "local-part", seqNum: 1, optionId: optionId! },
  data: { species, treeCount: Number(treeCount), plantedOn: "2026-10-15", location: { lat: 43.65, lng: -79.38 },
          photoUrls, media: `${frames.length} frames from a 32-second video`, notes: "" },
});
await v.idle();
const s = await v.status("local-user", "tree_plantation", "v1", "local-test", "local-part", 1);
console.log(JSON.stringify({ result: s.verdict?.result, score: s.verdict?.score, reasons: s.verdict?.reasons, model: s.verdict?.model }, null, 2));
