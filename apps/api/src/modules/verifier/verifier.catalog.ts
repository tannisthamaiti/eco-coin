import crypto from "crypto";
import type { VerifierDriveOption } from "@repo/shared";
import type { VerifierStore } from "./verifier.store.js";

/**
 * The prompt catalog, kept in R2 next to the data:
 *
 *   prompts/<template>/<version>/index.json
 *   prompts/<template>/<version>/system.md               shared by every drive
 *   prompts/<template>/<version>/drives/<drive>.md       one user prompt per drive
 *
 * index.json pins every file by sha256. A prompt whose file does not match its
 * hash is refused, so a published version cannot change underneath its
 * verdicts. apps/api/scripts/push-verifier-catalog.ts writes the index and
 * uploads the files.
 */
export interface CatalogIndex {
  template: string;
  version: string;
  /** How many earlier PASSED submissions of the same participation the LLM sees. */
  historyRounds: number;
  system: { file: string; sha256: string };
  drives: { id: string; label: { en: string; hi: string }; file: string; sha256: string }[];
}

export interface Catalog {
  index: CatalogIndex;
  system: string;
  drives: Map<string, { option: VerifierDriveOption; text: string; sha256: string }>;
}

export class CatalogError extends Error {
  constructor(message: string, public status = 503) {
    super(message);
  }
}

export const sha256 = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; catalog: Catalog }>();

export function clearCatalogCache() {
  cache.clear();
}

export async function loadCatalog(store: VerifierStore, template: string, version: string): Promise<Catalog> {
  const base = `prompts/${template}/${version}/`;
  const hit = cache.get(base);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.catalog;

  const raw = await store.getText(`${base}index.json`);
  if (raw === null) throw new CatalogError(`No prompts are published for ${template} ${version}.`, 404);
  let index: CatalogIndex;
  try {
    index = JSON.parse(raw);
  } catch {
    throw new CatalogError(`The prompt index for ${template} ${version} is not valid JSON.`);
  }

  const read = async (file: string, expected: string) => {
    const text = await store.getText(`${base}${file}`);
    if (text === null) throw new CatalogError(`Prompt file ${file} is missing for ${template} ${version}.`);
    if (sha256(text) !== expected) {
      throw new CatalogError(`Prompt file ${file} for ${template} ${version} does not match its pinned hash.`);
    }
    return text;
  };

  const system = await read(index.system.file, index.system.sha256);
  const drives = new Map<string, { option: VerifierDriveOption; text: string; sha256: string }>();
  for (const d of index.drives) {
    drives.set(d.id, { option: { id: d.id, label: d.label }, text: await read(d.file, d.sha256), sha256: d.sha256 });
  }
  const catalog = { index, system, drives };
  cache.set(base, { at: Date.now(), catalog });
  return catalog;
}
