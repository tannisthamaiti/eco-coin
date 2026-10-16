/**
 * Publishes a verifier prompt catalog to R2.
 *
 *   pnpm tsx scripts/push-verifier-catalog.ts verifier-catalog/tree_plantation/v1 --dry-run
 *   pnpm tsx scripts/push-verifier-catalog.ts verifier-catalog/tree_plantation/v1
 *
 * Uploads the prompt files first and index.json last, so a half-finished upload
 * never publishes an index that points at files that are not there yet.
 * Needs VERIFIER_R2_BUCKET and the R2 credentials in .env.
 */
import "dotenv/config";
import { buildCatalog } from "../src/modules/verifier/verifier.catalog-build.js";
import { verifierStoreFromEnv } from "../src/modules/verifier/verifier.store.js";

const dir = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!dir) {
  console.error("usage: tsx scripts/push-verifier-catalog.ts <catalog folder> [--dry-run]");
  process.exit(1);
}

const { prefix, files, index } = buildCatalog(dir);
console.log(JSON.stringify(index, null, 2));
if (dryRun) {
  console.log(`dry run: would upload ${files.length} files + index.json to ${prefix}`);
  process.exit(0);
}

const store = verifierStoreFromEnv();
if (!store) {
  console.error("VERIFIER_R2_BUCKET or the R2 credentials are not set.");
  process.exit(1);
}
for (const f of files) {
  await store.put(`${prefix}${f.name}`, f.text, "text/markdown; charset=utf-8");
  console.log("uploaded", `${prefix}${f.name}`);
}
await store.put(`${prefix}index.json`, JSON.stringify(index, null, 2));
console.log("uploaded", `${prefix}index.json`);
