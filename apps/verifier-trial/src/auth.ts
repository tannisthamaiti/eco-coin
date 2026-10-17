import crypto from "crypto";
import type { Req, Res } from "./common.js";

/**
 * Login for the trial: two roles.
 *   admin  organiser screens (create and publish events) + participant screens
 *   user   participant screens only
 *
 * Accounts live in the TRIAL_ACCOUNTS setting as password HASHES (scrypt with a
 * salt per account), never as passwords:
 *   [{"username":"tannistha","role":"admin","salt":"…","hash":"…"}, …]
 * scripts/setup-trial-accounts.sh creates them; the owner chooses the passwords.
 *
 * A login gives a signed session cookie (HMAC-SHA256 with TRIAL_SESSION_SECRET),
 * valid 12 hours, HttpOnly, Secure, SameSite=Strict.
 */
export type Role = "admin" | "user";
export interface Session { u: string; role: Role; exp: number }
interface Account { username: string; role: Role; salt: string; hash: string }

const COOKIE = "vt_session";
const TTL_S = 12 * 60 * 60;
const USERNAME = /^[a-z0-9_-]{3,32}$/;

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex");
  return { salt, hash };
}

function accounts(): Account[] {
  try {
    const list = JSON.parse(process.env.TRIAL_ACCOUNTS ?? "[]");
    return Array.isArray(list) ? list.filter((a) => USERNAME.test(a?.username) && (a.role === "admin" || a.role === "user")) : [];
  } catch {
    return [];
  }
}

function secret(): string | null {
  const s = process.env.TRIAL_SESSION_SECRET ?? "";
  return s.length >= 32 ? s : null;
}

export function authConfigured(): boolean {
  return accounts().length > 0 && secret() !== null;
}

/** Same time whether the user exists or not, so a wrong username is not revealed. */
export function checkLogin(username: string, password: string): Account | null {
  const acc = accounts().find((a) => a.username === username.toLowerCase());
  const { hash } = hashPassword(password, acc?.salt ?? "0".repeat(32));
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(acc?.hash ?? "0".repeat(64), "hex");
  return acc && a.length === b.length && crypto.timingSafeEqual(a, b) ? acc : null;
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (data: string, key: string) => crypto.createHmac("sha256", key).update(data).digest("base64url");

export function issueSession(res: Res, acc: { username: string; role: Role }, now = Date.now()) {
  const key = secret();
  if (!key) throw Object.assign(new Error("Login is not set up (TRIAL_SESSION_SECRET missing)."), { statusCode: 503 });
  const body = b64(JSON.stringify({ u: acc.username, role: acc.role, exp: Math.floor(now / 1000) + TTL_S }));
  res.setHeader("Set-Cookie", `${COOKIE}=${body}.${sign(body, key)}; Path=/; Max-Age=${TTL_S}; HttpOnly; Secure; SameSite=Strict`);
}

export function clearSession(res: Res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
}

export function readSession(req: Req, now = Date.now()): Session | null {
  const key = secret();
  if (!key) return null;
  const raw = (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [body, mac] = raw.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, key));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
    if (s.exp * 1000 < now) return null;
    // The account must still exist with the same role: removing someone from
    // TRIAL_ACCOUNTS ends their session at once.
    const acc = accounts().find((a) => a.username === s.u);
    return acc && acc.role === s.role ? s : null;
  } catch {
    return null;
  }
}
