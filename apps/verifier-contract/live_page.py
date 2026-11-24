"""The "Test a real video" page served at /live.

It runs the real contract v1 flow against the live verifier. vercel.json forwards
/trial/* to the verifier trial, so the page, the login cookie and the API calls share
one origin. Video parts go straight to R2, so the R2 bucket's CORS rule must allow PUT
from this site and expose the ETag header.
"""

LIVE_HTML = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test a real video</title>
<style>
:root{--bg:#fafaf7;--fg:#1d1d1b;--muted:#6b6b66;--line:#ddd9cf;--accent:#1f6f5c;--ok:#2e7d32;--weak:#c08a00;--bad:#b3261e;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fg:#ecebe6;--muted:#a3a29b;--line:#36352f;--accent:#5cc2a6;--ok:#66bb6a;--weak:#e0b33c;--bad:#ef6f66;--card:#1f1f1c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:24px 16px 64px}h1{font-size:22px;margin:0 0 4px}p.sub{color:var(--muted);margin:0 0 20px}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin-bottom:14px}
h2{font-size:15px;margin:0 0 10px}label{display:block;font-size:13px;color:var(--muted);margin:8px 0 2px}
input,select,button{font:inherit;width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}
button{background:var(--accent);color:#fff;border:0;cursor:pointer;margin-top:12px}button:disabled{opacity:.5;cursor:default}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}.muted{color:var(--muted);font-size:13px}
#log{font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;color:var(--muted);max-height:220px;overflow:auto}
.bar{height:8px;background:var(--line);border-radius:4px;overflow:hidden;margin-top:8px}.bar>div{height:100%;width:0;background:var(--accent)}
.outcome{font-size:20px;font-weight:600}.PASS{color:var(--ok)}.FAIL{color:var(--bad)}.UNCERTAIN{color:var(--weak)}
.strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(28px,1fr));gap:4px;margin-top:10px}
.cell{height:28px;border-radius:4px;font-size:11px;display:flex;align-items:center;justify-content:center;color:#fff}
.heard{background:var(--ok)}.weak{background:var(--weak)}.missed{background:var(--bad)}
a{color:var(--accent)}
</style></head><body><main>
<h1>Test a real video</h1>
<p class="sub">Runs contract v1 for real: <code>POST /v1/uploads</code>, parts to R2, <code>/complete</code>, <code>POST /v1/verifier/…/submissions</code>, then the result. A Paani recital is checked by the Hetzner worker and can take a few minutes. <a href="/docs">Contract docs</a></p>

<section id="loginBox"><h2>1 · Log in (verifier trial account)</h2>
<div class="row"><div><label>Username</label><input id="user" autocomplete="username"></div>
<div><label>Password</label><input id="pass" type="password" autocomplete="current-password"></div></div>
<button id="loginBtn">Log in</button><div id="who" class="muted"></div></section>

<section><h2>2 · Event and option</h2>
<div class="row"><div><label>Version</label><select id="version"><option>v2</option><option>v1</option></select></div>
<div><label>Event</label><select id="event"></select></div></div>
<label>Option (pick the Paani / recitation one)</label><select id="option"></select>
<div class="row"><div><label>participationId</label><input id="pid"></div><div><label>seqNum</label><input id="seq" type="number" min="1" value="1"></div></div>
</section>

<section><h2>3 · Video</h2>
<input id="file" type="file" accept="video/mp4,video/quicktime,video/3gpp">
<button id="go" disabled>Upload and check</button>
<div class="bar"><div id="prog"></div></div><div id="log"></div></section>

<section id="resultBox" hidden><h2>4 · Result</h2><div id="result"></div></section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const log = (m) => { $("log").textContent += m + "\n"; $("log").scrollTop = 1e9; };
$("pid").value = "live-" + new Date().toISOString().slice(0, 10);

async function api(method, path, body) {
  const r = await fetch("/trial" + path, { method, headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(j && j.message) || text.slice(0, 200)}`);
  return j && "data" in j && j.success ? j.data : j;
}

async function whoami() {
  try { const w = await api("GET", "/api/login"); $("who").textContent = `Logged in as ${w.username} (${w.role}).`; await loadEvents(); return true; }
  catch { $("who").textContent = "Not logged in."; return false; }
}
$("loginBtn").onclick = async () => {
  try { await api("POST", "/api/login", { username: $("user").value.trim(), password: $("pass").value }); await whoami(); }
  catch (e) { $("who").textContent = e.message; }
};
let events = [];
async function loadEvents() {
  events = (await api("GET", "/api/event?version=" + $("version").value)).events || [];
  $("event").innerHTML = events.map((e) => `<option value="${e.eventId}">${e.eventId}${e.publishedAt ? "" : " (draft)"}</option>`).join("");
  fillOptions(); $("go").disabled = !events.length;
}
function fillOptions() {
  const ev = events.find((e) => e.eventId === $("event").value);
  $("option").innerHTML = (ev ? ev.options : []).map((o) => `<option value="${o.id}">${o.label.en} (${o.id})</option>`).join("");
}
$("version").onchange = loadEvents; $("event").onchange = fillOptions;

async function sha256Hex(file) {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

$("go").onclick = async () => {
  const file = $("file").files[0]; if (!file) return alert("Choose a video first.");
  $("go").disabled = true; $("log").textContent = ""; $("resultBox").hidden = true;
  try {
    log(`Hashing ${file.name} (${(file.size / 1048576).toFixed(1)} MB)…`);
    const sha256 = await sha256Hex(file);
    const plan = await api("POST", "/v1/uploads", { kind: "video", mime: file.type || "video/mp4", bytes: file.size, sha256 });
    log(`POST /v1/uploads → ${plan.uploadId}, ${plan.multipart.partCount} parts of 10 MB`);
    const size = plan.multipart.partSize, parts = plan.multipart.parts, done = [];
    let next = 0;
    async function lane() {
      while (next < parts.length) {
        const p = parts[next++];
        const blob = file.slice((p.partNumber - 1) * size, p.partNumber * size);
        const r = await fetch(p.url, { method: "PUT", body: blob });
        const etag = r.headers.get("ETag");
        if (!r.ok || !etag) throw new Error(`Part ${p.partNumber}: ${r.status}${etag ? "" : " (no ETag: the R2 CORS rule must expose ETag for this site)"}`);
        done.push({ partNumber: p.partNumber, etag });
        $("prog").style.width = (100 * done.length / parts.length) + "%";
      }
    }
    await Promise.all([lane(), lane(), lane()]);
    log(`Uploaded ${done.length} parts straight to R2`);
    const info = await api("POST", `/v1/uploads/${plan.uploadId}/complete`, { parts: done });
    log(`POST /v1/uploads/${plan.uploadId}/complete → ${info.status}`);
    const meta = { eventId: $("event").value, activityVersion: $("version").value, participationId: $("pid").value.trim(),
                   seqNum: Number($("seq").value), optionId: $("option").value };
    const sub = await api("POST", `/v1/verifier/tree_plantation/${meta.activityVersion}/submissions`, { meta, data: { videoUploadId: plan.uploadId } });
    log(`POST /v1/verifier/tree_plantation/${meta.activityVersion}/submissions → ${sub.status} (${sub.checkKind})`);
    $("seq").value = meta.seqNum + 1;
    await poll(meta, sub);
  } catch (e) { log("Error: " + e.message); }
  $("go").disabled = false;
};

async function poll(meta, s) {
  const path = `/v1/verifier/tree_plantation/${meta.activityVersion}/events/${meta.eventId}/submissions/${meta.participationId}/${meta.seqNum}`;
  const t0 = Date.now();
  while (s.status !== "checked") {
    log(`Waiting for the check… ${Math.round((Date.now() - t0) / 1000)} s`);
    await new Promise((r) => setTimeout(r, 15000));
    s = await api("GET", path);
  }
  log(`GET ${path} → checked`);
  show(s.result);
}

function show(r) {
  const m = r.metrics || {};
  let html = `<div class="outcome ${r.outcome}">${r.outcome}</div><div class="muted">score ${r.score} · model ${r.model.id}${r.model.version ? "@" + r.model.version : ""} · ${r.checkedAt}</div><ul>`;
  html += r.reasons.map((x) => `<li><code>${x.code}</code> ${x.text.en}</li>`).join("") + "</ul>";
  if (m.kind === "recitation") {
    html += `<div>${m.stanzasHeard} of ${m.stanzasTotal} stanzas heard · coverage ${Math.round(m.coverage * 100)}% · in order: ${m.inOrder ? "yes" : "no"}</div><div class="strip">`;
    html += (m.perStanza || []).map((p) => `<div class="cell ${p.status}" title="${p.stanzaId || p.index}: ${p.status}">${p.index}</div>`).join("") + "</div>";
    html += `<p class="muted">Green heard · yellow weak · red missed</p>`;
  }
  html += `<details><summary class="muted">Raw v1 result</summary><pre id="raw"></pre></details>`;
  $("result").innerHTML = html; $("raw").textContent = JSON.stringify(r, null, 2); $("resultBox").hidden = false;
}
whoami();
</script></body></html>"""
