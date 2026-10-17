// Bundles each function in src/api into one self-contained file under dist/api
// (dependencies included), copies the test page, and writes vercel.json, so
// dist/ can be deployed with `vercel deploy dist` and no monorepo setup.
import { build } from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "dist");
fs.rmSync(path.join(dist, "api"), { recursive: true, force: true });
fs.mkdirSync(path.join(dist, "api"), { recursive: true });

const entries = fs.readdirSync(path.join(here, "src/api")).filter((f) => f.endsWith(".ts"));
for (const f of entries) {
  await build({
    entryPoints: [path.join(here, "src/api", f)],
    outfile: path.join(dist, "api", f.replace(/\.ts$/, ".js")),
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    alias: { "@repo/shared": path.join(here, "../../packages/shared/src/index.ts") },
    // Vercel calls the module's export; make it the handler itself.
    footer: { js: "module.exports = module.exports.default || module.exports;" },
    logLevel: "warning",
  });
}
fs.copyFileSync(path.join(here, "public/index.html"), path.join(dist, "index.html"));
fs.writeFileSync(
  path.join(dist, "vercel.json"),
  JSON.stringify({ functions: { "api/*.js": { maxDuration: 60 } } }, null, 2),
);
console.log(`built ${entries.length} functions into ${dist}`);
