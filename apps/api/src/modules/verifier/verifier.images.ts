import type { ImageLoader } from "./verifier.service.js";
import type { VerifierStore } from "./verifier.store.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Loads the photos a submission points at.
 *
 * Photos uploaded through the verifier sit in its own R2 folder; those are read
 * through the private S3 API, so they still load after the public domain blocks
 * that folder. Any other photo is fetched only from allowed hosts (the R2
 * public base and VERIFIER_IMAGE_HOSTS), because the URLs come from users and
 * the server must not fetch arbitrary addresses.
 */
export function makeImageLoader(opts: { store: VerifierStore; publicBase?: string; prefix: string; extraHosts?: string }): ImageLoader {
  const base = (opts.publicBase ?? "").replace(/\/+$/, "");
  const allowed = new Set(
    [base, ...(opts.extraHosts ?? "").split(",")]
      .map((h) => h.trim())
      .filter(Boolean)
      .map((h) => {
        try { return new URL(h.includes("://") ? h : `https://${h}`).host; } catch { return ""; }
      })
      .filter(Boolean),
  );

  return async (url: string) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const own = base ? `${base}/${opts.prefix}` : "";
    if (own && url.startsWith(own)) {
      const bytes = await opts.store.getBytes(url.slice(own.length));
      return bytes && bytes.length <= MAX_IMAGE_BYTES ? bytes : null;
    }
    if (u.protocol !== "https:" || !allowed.has(u.host)) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= MAX_IMAGE_BYTES ? buf : null;
  };
}
