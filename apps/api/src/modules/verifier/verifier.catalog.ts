import crypto from "crypto";
import type { VerifierStore } from "./verifier.store.js";

/**
 * The prompt catalog, one master prompt per activity version, kept in R2:
 *
 *   prompts/<template>/<version>/index.json
 *   prompts/<template>/<version>/system.md    rules and the answer format
 *   prompts/<template>/<version>/master.md    the user prompt, with {{option}},
 *                                             {{submission}} and {{history}}
 *
 * index.json pins both files by sha256. A file that does not match its hash is
 * refused, so a published version cannot change underneath its verdicts. To
 * change the prompt, publish a new version (scripts/push-verifier-catalog.ts).
 */
export interface CatalogIndex {
  template: string;
  version: string;
  /** How many earlier PASSED submissions of the same participation the LLM sees. */
  historyRounds: number;
  system: { file: string; sha256: string };
  master: { file: string; sha256: string };
}

export interface Catalog {
  index: CatalogIndex;
  system: string;
  master: string;
  /** sha256 of system + master, stored with every verdict. */
  promptSha256: string;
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
  if (raw === null) throw new CatalogError(`No prompt is published for ${template} ${version}.`, 404);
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
  const master = await read(index.master.file, index.master.sha256);
  const catalog = { index, system, master, promptSha256: sha256(`${system}\n---\n${master}`) };
  cache.set(base, { at: Date.now(), catalog });
  return catalog;
}
