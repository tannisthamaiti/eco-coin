import fs from "fs";
import path from "path";
import { sha256, type CatalogIndex } from "./verifier.catalog.js";

/**
 * Reads a catalog folder (catalog.json + the prompt files it names) and returns
 * the files to publish, with index.json pinning each file's sha256.
 * Used by scripts/push-verifier-catalog.ts and by the tests.
 */
export function buildCatalog(dir: string): { prefix: string; files: { name: string; text: string }[]; index: CatalogIndex } {
  const src = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf-8"));
  const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf-8");

  const system = read(src.system);
  const files = [{ name: src.system as string, text: system }];
  const drives = (src.drives as { id: string; label: { en: string; hi: string }; file: string }[]).map((d) => {
    const text = read(d.file);
    files.push({ name: d.file, text });
    return { id: d.id, label: d.label, file: d.file, sha256: sha256(text) };
  });

  const index: CatalogIndex = {
    template: src.template,
    version: src.version,
    historyRounds: src.historyRounds ?? 3,
    system: { file: src.system, sha256: sha256(system) },
    drives,
  };
  return { prefix: `prompts/${src.template}/${src.version}/`, files, index };
}
