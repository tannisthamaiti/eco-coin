import type { IncomingMessage, ServerResponse } from "http";
import { cerebrasConfigured, cerebrasJson } from "../../api/src/modules/verification/providers/cerebras.js";
import { makeImageLoader } from "../../api/src/modules/verifier/verifier.images.js";
import { PostgresVerifierIndex, verifierIndexFromEnv } from "../../api/src/modules/verifier/verifier.index.js";
import { createVerifier, type Verifier } from "../../api/src/modules/verifier/verifier.service.js";
import { verifierPrefix, verifierStoreFromEnv, type VerifierStore } from "../../api/src/modules/verifier/verifier.store.js";

/**
 * The Vercel trial of the mini-app verifier. Same verifier code as the API;
 * this file only wires it to Vercel's Node functions.
 *
 * Access: the deployment sits behind Vercel Authentication, so only the
 * owner's Vercel account can reach it. Inside, everyone acts as one trial
 * user, because the trial has no eco-coin login.
 */
export const TRIAL_USER = "trial-user";
export const TEMPLATE = "tree_plantation";

export type Req = IncomingMessage & { body?: unknown; query?: Record<string, string | string[]> };
export type Res = ServerResponse;

let verifier: Verifier | null | undefined;
let store: VerifierStore | null = null;

export function setup(): { verifier: Verifier; store: VerifierStore } {
  if (verifier === undefined) {
    store = verifierStoreFromEnv();
    verifier = store && cerebrasConfigured()
      ? createVerifier({
          store,
          index: verifierIndexFromEnv(),
          judge: async ({ system, user }) => {
            const out = await cerebrasJson<unknown>({ system, user, maxTokens: 3000 });
            return { value: out.value, model: out.model };
          },
          loadImage: makeImageLoader({ store, publicBase: process.env.R2_PUBLIC_BASE_URL, prefix: verifierPrefix() }),
        })
      : null;
  }
  if (!verifier || !store) {
    throw Object.assign(new Error("The trial is not configured yet: add CEREBRAS_API_KEY and the R2 settings in Vercel."), { statusCode: 503 });
  }
  return { verifier, store };
}

export function config() {
  return {
    storage: Boolean(verifierStoreFromEnv()),
    llm: cerebrasConfigured(),
    index: verifierIndexFromEnv() instanceof PostgresVerifierIndex ? "postgres" : "off",
    prefix: verifierPrefix(),
    publicBase: process.env.R2_PUBLIC_BASE_URL ?? null,
  };
}

export function send(res: Res, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export async function body<T = any>(req: Req): Promise<T> {
  if (req.body !== undefined) return (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as T;
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf-8");
  return (text ? JSON.parse(text) : {}) as T;
}

export function query(req: Req, name: string): string {
  const fromVercel = req.query?.[name];
  if (fromVercel !== undefined) return String(Array.isArray(fromVercel) ? fromVercel[0] : fromVercel);
  return new URL(req.url ?? "/", "http://x").searchParams.get(name) ?? "";
}

/** Wraps a handler: method check, plain-sentence errors (ApiError, zod) with the right status. */
export function handler(methods: string[], fn: (req: Req, res: Res) => Promise<void>) {
  return async (req: Req, res: Res) => {
    if (!methods.includes(req.method ?? "")) return send(res, 405, { message: `Use ${methods.join(" or ")}.` });
    try {
      await fn(req, res);
    } catch (err: any) {
      if (err?.name === "ZodError" && Array.isArray(err.issues)) {
        return send(res, 400, { message: err.issues.map((i: any) => i.message).join("; ") });
      }
      const status = err?.statusCode ?? 500;
      if (status >= 500) console.error("[verifier-trial]", err);
      send(res, status, { message: err?.message ?? "Something went wrong." });
    }
  };
}
