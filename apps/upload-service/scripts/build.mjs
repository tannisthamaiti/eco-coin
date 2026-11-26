// Bundles the service into one file (dependencies included) so the Hetzner box
// needs only node: no pnpm install there.
import { build } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
await build({
  entryPoints: [path.join(here, "src/main.ts")],
  outfile: path.join(here, "dist/server.cjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  logLevel: "warning",
});
console.log("built dist/server.cjs");
