import fs from "fs";
import path from "path";
import { sha256, type CatalogIndex } from "./verifier.catalog.js";

/**
 * Reads a catalog folder (catalog.json + system.md + master.md) and returns the
 * files to publish, with index.json pinning each file's sha256.
 * Used by scripts/push-verifier-catalog.ts and by the tests.
 */
export function buildCatalog(dir: string): { prefix: string; files: { name: string; text: string }[]; index: CatalogIndex } {
  const src = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf-8"));
  const system = fs.readFileSync(path.join(dir, src.system), "utf-8");
  const master = fs.readFileSync(path.join(dir, src.master), "utf-8");
  const index: CatalogIndex = {
    template: src.template,
    version: src.version,
    historyRounds: src.historyRounds ?? 3,
    system: { file: src.system, sha256: sha256(system) },
    master: { file: src.master, sha256: sha256(master) },
  };
  return {
    prefix: `prompts/${src.template}/${src.version}/`,
    files: [{ name: src.system, text: system }, { name: src.master, text: master }],
    index,
  };
}
