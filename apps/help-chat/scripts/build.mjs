// Bundles the server into one file (dependencies included) so the Hetzner box
// needs only node and the help/ folder: no pnpm install there.
import { build } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
await build({
  entryPoints: [path.join(here, "src/main.ts")],
  outfile: path.join(here, "dist/server.js"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  logLevel: "warning",
});
console.log("built dist/server.js");
