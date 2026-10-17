/**
 * Runs the same clip's frames through the verifier once per drive option and
 * records, for each: the event option (what the organiser set), the submission
 * JSON (what the app sends), the exact prompt the model received (system +
 * filled master prompt), and the verdict. Real Cerebras model; nothing is
 * written to R2 or Supabase.
 *
 *   CEREBRAS_API_KEY=... tsx scripts/try-verifier-drives.ts <out.json> <frame.jpg>...
 */
import fs from "fs";
import path from "path";
import type { EventOption, SubmissionEnvelope } from "@repo/shared";
import { buildCatalog } from "../src/modules/verifier/verifier.catalog-build.js";
import { cerebrasJson } from "../src/modules/verification/providers/cerebras.js";
import { createVerifier, type JudgePart } from "../src/modules/verifier/verifier.service.js";
import { MemoryVerifierStore } from "../src/modules/verifier/verifier.store.js";

const [out, ...frames] = process.argv.slice(2);
const dir = path.resolve("verifier-catalog/tree_plantation/v1");
const example = JSON.parse(fs.readFileSync(path.join(dir, "example-event.json"), "utf-8")) as { options: EventOption[] };
const MANGO: EventOption = {
  id: "mango-tree-drive",
  label: { en: "Mango tree drive", hi: "आम वृक्षारोपण अभियान" },
  description: "Mango saplings (Mangifera indica), often grafted, planted in the ground in a homestead or orchard. Long, narrow, leathery leaves with a clear midrib; new leaves are often reddish or bronze. A stake or small basin around the sapling is common.",
};
const options = [example.options[0]!, MANGO, example.options[2]!]; // neem, mango, afforestation
const runs = [
  { optionId: "neem-tree-drive", species: "neem" },
  { optionId: "mango-tree-drive", species: "mango" },
  { optionId: "afforestation-drive", species: "native saplings (mixed)" },
];

const store = new MemoryVerifierStore();
const { prefix, files, index } = buildCatalog(dir);
for (const f of files) await store.put(`${prefix}${f.name}`, f.text);
await store.put(`${prefix}index.json`, JSON.stringify(index));
const photoUrls: string[] = [];
for (const [i, f] of frames.entries()) {
  await store.put(`photos/clip/${i}.jpg`, fs.readFileSync(f!));
  photoUrls.push(`https://videos.escache.org/verifier-trial/photos/clip/frame-${i + 1}.jpg`);
}

let lastCall: { system: string; user: JudgePart[]; seconds: number } | null = null;
const v = createVerifier({
  store,
  judge: async ({ system, user }) => {
    const t0 = Date.now();
    const res = await cerebrasJson<unknown>({ system, user, maxTokens: 3000 });
    lastCall = { system, user, seconds: (Date.now() - t0) / 1000 };
    return { value: res.value, model: res.model };
  },
  loadImage: async (url) => {
    const i = Number(/frame-(\d+)\.jpg$/.exec(url)?.[1] ?? 0) - 1;
    return store.getBytes(`photos/clip/${i}.jpg`);
  },
});
await v.saveEvent("tree_plantation", "v1", "demo-event", { options });
await v.publishEvent("tree_plantation", "v1", "demo-event");

const results = [];
for (const r of runs) {
  const envelope: SubmissionEnvelope = {
    meta: { eventId: "demo-event", activityVersion: "v1", participationId: `demo-${r.optionId}`, seqNum: 1, optionId: r.optionId },
    data: { species: r.species, treeCount: 3, plantedOn: "2026-10-15", photoUrls,
            media: `${frames.length} frames from a 32-second video`, notes: "" },
  };
  await v.submit("demo-user", "tree_plantation", "v1", envelope);
  await v.idle();
  const s = await v.status("demo-user", "tree_plantation", "v1", "demo-event", envelope.meta.participationId, 1);
  const call = lastCall as unknown as { system: string; user: JudgePart[]; seconds: number };
  results.push({
    optionId: r.optionId,
    option: options.find((o) => o.id === r.optionId),
    envelope,
    prompt: {
      system: call.system,
      user: (call.user[0] as { text: string }).text,
      images: call.user.filter((p) => p.type === "image").length,
    },
    seconds: call.seconds,
    verdict: s.verdict,
  });
  console.log(`${r.optionId}: ${s.verdict?.result} ${s.verdict?.score} (${call.seconds.toFixed(1)} s)`);
}
fs.writeFileSync(out!, JSON.stringify({ promptIndex: index, results }, null, 2));
