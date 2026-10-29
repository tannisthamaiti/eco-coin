import "./style.css";

const HELP_API = (import.meta.env.VITE_HELP_API ?? "https://upload.escache.org/ecocoin/help").replace(/\/$/, "");

type Msg = { role: "user" | "assistant"; content: string };
type Reply = { reply: string; helper: string; tools_used: string[]; link?: { label: string; screen: string } };

const HELPER_NAMES: Record<string, string> = {
  guide: "App guide",
  rewards: "Rewards",
  account: "Your account",
  status: "Upload status",
  general: "General",
};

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
      headers: { "Content-Type": "application/json" },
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

