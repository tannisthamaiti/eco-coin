/**
 * Refills public.verifier_index from the verifier's files in R2.
 *
 *   pnpm tsx scripts/rebuild-verifier-index.ts            upsert every submission
 *   pnpm tsx scripts/rebuild-verifier-index.ts --dry-run  count only
 *
 * R2 is the record, so this is safe to run any time: after creating the
 * database, after a failed index write, or to check the two agree.
 * Needs VERIFIER_R2_BUCKET (+ R2 credentials) and the index settings in .env
 * (VERIFIER_INDEX_SUPABASE_URL + VERIFIER_INDEX_SUPABASE_KEY).
 */
import "dotenv/config";
import type { VerifierVerdict } from "@repo/shared";
import { indexKind, verifierIndexFromEnv } from "../src/modules/verifier/verifier.index.js";
import { verifierStoreFromEnv } from "../src/modules/verifier/verifier.store.js";

const dryRun = process.argv.includes("--dry-run");
const store = verifierStoreFromEnv();
if (!store) {
  console.error("VERIFIER_R2_BUCKET or the R2 credentials are not set.");
  process.exit(1);
}
const index = verifierIndexFromEnv();
if (!dryRun && indexKind(index) === "off") {
  console.error("Set VERIFIER_INDEX_SUPABASE_URL + VERIFIER_INDEX_SUPABASE_KEY (or VERIFIER_INDEX_DATABASE_URL) first.");
  process.exit(1);
}

const keys = (await store.list("submissions/")).filter((k) => k.endsWith(".json"));
let done = 0;
for (const key of keys) {
  const sub = JSON.parse((await store.getText(key)) ?? "null");
  if (!sub?.envelope) continue;
  const verdictKey = key.replace(/^submissions\//, "verdicts/");
  const vText = await store.getText(verdictKey);
  const verdict: VerifierVerdict | null = vText ? JSON.parse(vText) : null;
  const [, template] = key.split("/");
  const m = sub.envelope.meta;
  if (!dryRun) {
    await index.upsert({
      key, template: sub.template ?? template, version: sub.version ?? m.activityVersion, userId: sub.userId,
      participationId: m.participationId, seqNum: m.seqNum, eventId: m.eventId, optionId: m.optionId,
      status: verdict ? verdict.result : "checking", score: verdict?.score ?? null,
      submittedAt: sub.submittedAt, checkedAt: verdict?.checkedAt ?? null, verdictKey: verdict ? verdictKey : null,
    });
  }
  done++;
}
console.log(`${dryRun ? "would index" : "indexed"} ${done} submissions`);
process.exit(0);
