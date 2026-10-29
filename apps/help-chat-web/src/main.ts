import "./style.css";

const HELP_API = (import.meta.env.VITE_HELP_API ?? "https://upload.escache.org/ecocoin/help").replace(/\/$/, "");
const ECOCOIN_API = (import.meta.env.VITE_ECOCOIN_API ?? "https://upload.escache.org/ecocoin/api/v1").replace(/\/$/, "");

type Msg = { role: "user" | "assistant"; content: string };
type Reply = { reply: string; helper: string; tools_used: string[]; link?: { label: string; screen: string } };

const HELPER_NAMES: Record<string, string> = {
  guide: "App guide",
  rewards: "Rewards",
  account: "Your account",
  status: "Upload status",
  general: "General",
};

// Kept in memory only: closing or reloading the page signs you out.
let token: string | null = null;
const history: Msg[] = [];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = $("log");
const askForm = $<HTMLFormElement>("ask");
const q = $<HTMLInputElement>("q");
const send = $<HTMLButtonElement>("send");
const lang = $<HTMLSelectElement>("lang");

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Just enough markdown for short answers: bold, numbered and bullet lists, paragraphs. */
function render(md: string): string {
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const out: string[] = [];
  let list: "ol" | "ul" | null = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    const ul = line.match(/^[-*•]\s+(.*)$/);
    if (ol || ul) {
      const kind = ol ? "ol" : "ul";
      if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((ol ?? ul)![1]!)}</li>`);
    } else {
      close();
      if (line) out.push(`<p>${inline(line.replace(/^#+\s*/, ""))}</p>`);
    }
  }
  close();
  return out.join("");
}

function bubble(cls: string, html: string): HTMLDivElement {
  $("empty")?.remove();
  const d = document.createElement("div");
  d.className = `bubble ${cls}`;
  d.innerHTML = html;
  log.appendChild(d);
  d.scrollIntoView({ behavior: "smooth", block: "end" });
  return d;
}

async function ask(text: string) {
  history.push({ role: "user", content: text });
  bubble("me", esc(text));
  const wait = bubble("wait", "Thinking…");
  send.disabled = true;
  try {
    const res = await fetch(`${HELP_API}/api/help/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ messages: history.slice(-10), lang: lang.value || undefined }),
      signal: AbortSignal.timeout(90_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? "Help is not answering right now. Please try again in a minute.");
    const r = body as Reply;
    history.push({ role: "assistant", content: r.reply });
    wait.className = "bubble";
    const tags = [`<span class="tag">Answered by: ${esc(HELPER_NAMES[r.helper] ?? r.helper)}</span>`];
    if (r.link) tags.push(`<span class="tag">In the app: ${esc(r.link.label)}</span>`);
    wait.innerHTML = render(r.reply) + `<div class="meta">${tags.join("")}</div>`;
  } catch (e) {
    history.pop();
    wait.className = "bubble err";
    wait.textContent = e instanceof Error && e.name !== "TimeoutError" && e.name !== "TypeError"
      ? e.message
      : "Help is not answering right now. Please try again in a minute.";
  } finally {
    send.disabled = false;
    q.focus();
  }
}

askForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = q.value.trim();
  if (!text || send.disabled) return;
  q.value = "";
  void ask(text);
});
document.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) =>
  b.addEventListener("click", () => void ask(b.textContent ?? "")));

// ---- Sign in with the existing eco-coin login (phone + password, or SMS code).
const signinForm = $<HTMLFormElement>("signin");
const signinBtn = $<HTMLButtonElement>("signin-btn");
const msg = $("signin-msg");
const phone = $<HTMLInputElement>("phone");
const password = $<HTMLInputElement>("password");
const otp = $<HTMLInputElement>("otp");
let useOtp = false;

function showSignedIn(name: string | null) {
  $("who").textContent = name === null ? "" : name ? `Signed in as ${name}` : "Signed in";
  signinBtn.textContent = name !== null ? "Sign out" : "Sign in";
}

signinBtn.addEventListener("click", () => {
  if (token) {
    token = null;
    showSignedIn(null);
    return;
  }
  signinForm.hidden = !signinForm.hidden;
  if (!signinForm.hidden) phone.focus();
});
$("signin-cancel").addEventListener("click", () => { signinForm.hidden = true; msg.textContent = ""; });

$("otp-btn").addEventListener("click", async () => {
  if (!/^\d{10}$/.test(phone.value)) { msg.textContent = "Enter your 10-digit phone number first."; return; }
  msg.textContent = "Sending a code…";
  const res = await fetch(`${ECOCOIN_API}/auth/login-otp`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: phone.value }),
  }).catch(() => null);
  if (!res?.ok) { msg.textContent = "Could not send a code. Check the number, or use your password."; return; }
  useOtp = true;
  $("pw-row").hidden = true;
  $("otp-row").hidden = false;
  msg.textContent = "Code sent. Enter it above.";
  otp.focus();
});

signinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!/^\d{10}$/.test(phone.value)) { msg.textContent = "Enter your 10-digit phone number."; return; }
  msg.textContent = "Signing in…";
  const body = useOtp ? { phone: phone.value, otp: otp.value } : { phone: phone.value, password: password.value };
  const res = await fetch(`${ECOCOIN_API}/auth/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).catch(() => null);
  password.value = "";
  otp.value = "";
  if (!res) { msg.textContent = "The Eco-coin service is not answering. Please try later."; return; }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.data?.token) { msg.textContent = json?.message ?? "Sign-in failed. Check your number and password."; return; }
  token = json.data.token as string;
  const user = json.data.user ?? {};
  showSignedIn(user.name ?? user.fullName ?? "");
  signinForm.hidden = true;
  msg.textContent = "";
});
