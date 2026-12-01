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
  JSON.stringify({
    functions: { "api/*.js": { maxDuration: 60 } },
    // The Hetzner recitation checker calls the API paths it was written for.
    rewrites: [
      // The Help tab talks to the Help Chat backend on Hetzner through this
      // origin, so the backend needs no CORS entry for this app.
      { source: "/api/help/chat", destination: "https://upload.escache.org/ecocoin/help/api/help/chat" },
      { source: "/api/v1/recitations/worker/claim", destination: "/api/recitation-worker?action=claim" },
      { source: "/api/v1/recitations/worker/:id/result", destination: "/api/recitation-worker?action=result&id=:id" },
      // ML verifier contract v1: leased, signed recital jobs (src/api/ml-jobs.ts).
      { source: "/ml/v1/jobs/claim", destination: "/api/ml-jobs?action=claim" },
      { source: "/ml/v1/jobs/:id/heartbeat", destination: "/api/ml-jobs?action=heartbeat&id=:id" },
      { source: "/ml/v1/jobs/:id/result", destination: "/api/ml-jobs?action=result&id=:id" },
      // ML verifier contract v1, phone routes (src/api/v1.ts).
      { source: "/v1/live/events", destination: "/api/v1?r=events" },
      { source: "/v1/uploads", destination: "/api/v1?r=create" },
      { source: "/v1/uploads/:id/complete", destination: "/api/v1?r=complete&id=:id" },
      { source: "/v1/uploads/:id/check", destination: "/api/v1?r=check&id=:id" },
      { source: "/v1/uploads/:id", destination: "/api/v1?r=get&id=:id" },
      { source: "/v1/verifier/:template/:version/submissions", destination: "/api/v1?r=submit&template=:template&version=:version" },
      { source: "/v1/verifier/:template/:version/events/:eventId/options", destination: "/api/v1?r=options&template=:template&version=:version&eventId=:eventId" },
      { source: "/v1/verifier/:template/:version/events/:eventId/publish", destination: "/api/v1?r=publish&template=:template&version=:version&eventId=:eventId" },
      { source: "/v1/verifier/:template/:version/events/:eventId", destination: "/api/v1?r=event&template=:template&version=:version&eventId=:eventId" },
      { source: "/v1/checks", destination: "/api/ml-jobs?action=check" },
      { source: "/v1/verifier/:template/:version/events/:eventId/submissions/:participationId/:seqNum",
        destination: "/api/v1?r=status&template=:template&version=:version&eventId=:eventId&participationId=:participationId&seqNum=:seqNum" },
    ],
  }, null, 2),
);
console.log(`built ${entries.length} functions into ${dist}`);
