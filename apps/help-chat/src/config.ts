import fs from "node:fs";
import path from "node:path";

/** Reads KEY=value lines; quotes and CR stripped. Missing file reads as empty. */
export function readEnvFile(file: string): Record<string, string> {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return {}; }
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) out[m[1]!] = m[2]!.replace(/\r$/, "").replace(/^["']|["']$/g, "");
  }
  return out;
}

const here = process.cwd();
const local = readEnvFile(path.join(here, ".env"));
const env = (k: string, d = "") => process.env[k] ?? local[k] ?? d;

/**
 * The Cerebras key may live in this app's .env, or be read from another env
 * file on the same box (CEREBRAS_ENV_FILE) so the secret is never copied.
 * Only that one line is taken from the other file.
 */
function cerebrasKey(): string {
  const direct = env("CEREBRAS_API_KEY");
  if (direct) return direct;
  const other = env("CEREBRAS_ENV_FILE");
  return other ? readEnvFile(other).CEREBRAS_API_KEY ?? "" : "";
}

export const config = {
  port: Number(env("PORT", "3010")),
  cerebrasKey: cerebrasKey(),
  cerebrasBase: env("CEREBRAS_BASE_URL", "https://api.cerebras.ai/v1"),
  model: env("CEREBRAS_MODEL", "gpt-oss-120b"),
  ecocoinApi: env("ECOCOIN_API_BASE", "https://upload.escache.org/ecocoin/api/v1").replace(/\/$/, ""),
  allowedOrigins: env("ALLOWED_ORIGINS", "")
    .split(",").map((s) => s.trim()).filter(Boolean),
  ratePerHour: Number(env("RATE_LIMIT_PER_HOUR", "30")),
  helpDir: env("HELP_DIR", path.join(here, "help")),
  llmTimeoutMs: Number(env("LLM_TIMEOUT_MS", "25000")),
  apiTimeoutMs: Number(env("API_TIMEOUT_MS", "8000")),
  // Private question log for the admin report; "off" keeps nothing.
  logDir: env("HELP_LOG_DIR", path.join(here, "data")),
  logMonths: Number(env("HELP_LOG_MONTHS", "12")),
  // Shared secret for POST /api/help/report; the report is off until it is set (24+ characters).
  reportSecret: env("HELP_REPORT_SECRET"),
};
