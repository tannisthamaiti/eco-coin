import { config } from "../config";

export type ApiResult =
  | { ok: true; body: any }
  | { ok: false; reason: "not_signed_in" | "session_expired" | "unavailable" | "not_found" | "error"; note: string };

const UNAVAILABLE = "The eco-coin service is not answering right now. Please try again in a little while.";

/**
 * GET from the eco-coin API as the signed-in user. Read-only by construction:
 * this module has no other verb. The token is forwarded and never stored or
 * logged.
 */
export async function apiGet(path: string, token?: string): Promise<ApiResult> {
  if (!token) return { ok: false, reason: "not_signed_in", note: "The person is not signed in, so their own records cannot be read." };
  let res: Response;
  try {
    res = await fetch(`${config.ecocoinApi}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(config.apiTimeoutMs),
    });
  } catch {
    return { ok: false, reason: "unavailable", note: UNAVAILABLE };
  }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, reason: "session_expired", note: "The sign-in has expired. The person should sign in again." };
  }
  if (res.status === 404) return { ok: false, reason: "not_found", note: "Nothing was found." };
  // 5xx is the API or its database being down; say so rather than guess.
  if (res.status >= 500) return { ok: false, reason: "unavailable", note: UNAVAILABLE };
  if (!res.ok) return { ok: false, reason: "error", note: `The eco-coin service said ${res.status}.` };
  try {
    return { ok: true, body: await res.json() };
  } catch {
    return { ok: false, reason: "unavailable", note: UNAVAILABLE };
  }
}

// "token" alone means a credential here; tree tokens ("tokens", "activeTokens") stay.
const DROP = /url|uri|photo|image|video|media|signature|hash|secret|password|embedding|base64|otp|jwt|^token$|accesstoken|refreshtoken/i;

/**
 * Shrinks an API payload before it goes to the LLM: drops links, media and
 * anything credential-shaped, shortens long strings and lists, caps depth.
 */
export function compact(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  if (depth > 5) return "…";
  if (Array.isArray(value)) {
    const items = value.slice(0, 10).map((v) => compact(v, depth + 1));
    return value.length > 10 ? [...items, `(+${value.length - 10} more)`] : items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DROP.test(k)) continue;
      out[k] = compact(v, depth + 1);
    }
    return out;
  }
  return undefined;
}
