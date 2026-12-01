import type { IncomingMessage, ServerResponse } from "http";
import { cerebrasConfigured, cerebrasJson } from "../../api/src/modules/verification/providers/cerebras.js";
import { makeImageLoader } from "../../api/src/modules/verifier/verifier.images.js";
import { indexKind, verifierIndexFromEnv } from "../../api/src/modules/verifier/verifier.index.js";
import { createVerifier, type Verifier } from "../../api/src/modules/verifier/verifier.service.js";
import { createUploadChecks, type UploadChecks } from "../../api/src/modules/verifier/upload-checks.js";
import { videoPrint } from "../../api/src/modules/verifier/verifier.similarity.js";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { verifierPrefix, verifierR2FromEnv, verifierStoreFromEnv, type VerifierStore } from "../../api/src/modules/verifier/verifier.store.js";
import { authConfigured, readSession, type Role, type Session } from "./auth.js";

/**
 * The Vercel trial of the mini-app verifier. Same verifier code as the API;
 * this file only wires it to Vercel's Node functions.
 *
 * Access is by login (src/auth.ts): admins run the organiser screens, users
 * the participant screens. Each user's submissions are filed under their
 * username, so history and duplicates are per person.
 */
export const TEMPLATE = "tree_plantation";

/** "Seen before?" photos and videos: on unless VERIFIER_SIMILARITY=off. */
const similarityOn = () => (process.env.VERIFIER_SIMILARITY ?? "").toLowerCase() !== "off";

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
          // Recitation options: the video must be one of the user's own uploads (/api/video-upload);
          // the Hetzner worker gets a 6-hour signed link, because the public domain blocks this folder.
          videoKeyOf: (videoUrl, userId) => {
            const base = (process.env.R2_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "") + "/";
            const key = videoUrl.startsWith(base) ? decodeURIComponent(videoUrl.slice(base.length)) : "";
            return key.startsWith(`${verifierPrefix()}videos/${userId}/`) && !key.includes("..") ? key : null;
          },
          clipUrl: async (key) => {
            const r2 = verifierR2FromEnv()!;
            return getSignedUrl(r2.client, new GetObjectCommand({ Bucket: r2.bucket, Key: key }), { expiresIn: 6 * 3600 });
          },
          similarity: similarityOn(),
          // Size and ETag from R2, so a video is fingerprinted without downloading it.
          videoPrintOf: async (key) => {
            const r2 = verifierR2FromEnv()!;
            const head = await r2.client.send(new HeadObjectCommand({ Bucket: r2.bucket, Key: key }));
            return head.ETag && head.ContentLength ? videoPrint(head.ContentLength, head.ETag) : null;
          },
        })
      : null;
  }
  if (!verifier || !store) {
    throw Object.assign(new Error("The trial is not configured yet: add CEREBRAS_API_KEY and the R2 settings in Vercel."), { statusCode: 503 });
  }
  return { verifier, store };
}

/** The check that starts when a video lands in R2 (tree or Paani). Needs only the R2 settings. */
let uploadChecks: UploadChecks | null = null;
export function uploadChecksSetup(): UploadChecks {
  if (!uploadChecks) {
    const s = verifierStoreFromEnv();
    if (!s) throw Object.assign(new Error("The R2 settings are missing in Vercel."), { statusCode: 503 });
    uploadChecks = createUploadChecks({
      store: s,
      clipUrl: async (key) => {
        const r2 = verifierR2FromEnv()!;
        return getSignedUrl(r2.client, new GetObjectCommand({ Bucket: r2.bucket, Key: key }), { expiresIn: 6 * 3600 });
      },
    });
  }
  return uploadChecks;
}

export function config() {
  return {
    storage: Boolean(verifierStoreFromEnv()),
    llm: cerebrasConfigured(),
    index: indexKind(verifierIndexFromEnv()),
    login: authConfigured(),
    similarity: similarityOn(),
    prefix: verifierPrefix(),
    helpReport: Boolean(process.env.HELP_REPORT_SECRET),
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

/** Who may call a route: anyone, any logged-in account, or admins only. */
export type Access = "public" | "login" | "admin";
export type Ctx = { session: Session | null };

/**
 * Wraps a handler: method check, access check, plain-sentence errors (ApiError,
 * zod) with the right status. `access` may depend on the method, e.g. GET for
 * any login but PUT for admins.
 */
export function handler(
  methods: string[],
  access: Access | ((method: string) => Access),
  fn: (req: Req, res: Res, ctx: Ctx) => Promise<void>,
) {
  return async (req: Req, res: Res) => {
    const method = req.method ?? "";
    if (!methods.includes(method)) return send(res, 405, { message: `Use ${methods.join(" or ")}.` });
    const need = typeof access === "function" ? access(method) : access;
    const session = readSession(req);
    if (need !== "public" && !session) return send(res, 401, { message: "Please log in." });
    if (need === "admin" && session?.role !== "admin") return send(res, 403, { message: "Only an admin can do this." });
    try {
      await fn(req, res, { session });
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

/** The verifier's user id for a session: the username, so each person has their own folder. */
export const userIdOf = (ctx: Ctx) => ctx.session!.u;

/**
 * At most TRIAL_MAX_CHECKS_PER_HOUR new checks per user per hour (default 20),
 * so a shared or leaked password cannot run up the LLM bill. Counted in R2;
 * good enough for a trial (two simultaneous requests may both pass).
 */
export async function takeCheckSlot(store: VerifierStore, user: string, role: Role): Promise<void> {
  if (role === "admin") return;
  const max = Number(process.env.TRIAL_MAX_CHECKS_PER_HOUR ?? 20);
  const key = `ratelimit/${user}/${new Date().toISOString().slice(0, 13)}.json`;
  const used = Number(JSON.parse((await store.getText(key)) ?? '{"n":0}').n) || 0;
  if (used >= max) {
    throw Object.assign(new Error(`You have used your ${max} checks for this hour. Please try again later.`), { statusCode: 429 });
  }
  await store.put(key, JSON.stringify({ n: used + 1 }));
}
