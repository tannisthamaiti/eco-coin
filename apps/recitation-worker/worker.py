"""Paani Baawni recitation checker.

Leases the next submitted recitation from the eco-coin API (ML verifier contract v1), downloads
the video from its signed link, and checks that the clip is the stanza it claims to be, by forced alignment (Meta MMS,
int8, CPU only), then posts the result back to the API.

For each clip the stanza's own text is aligned to the audio, and so are DECOYS other stanzas.
Score = mean log-probability of the aligned characters. A clip passes when
  own score > every decoy's score, own > PASS_SCORE, and own - best decoy >= MIN_MARGIN.
It fails when a decoy fits at least as well, or own < FAIL_SCORE. Anything between is
borderline and goes to an officer. Measured on the anthem video (29 stanzas, music
included): own scores -1.53 .. -0.16, decoys never above -3.0.

The result promise to the user is 24 hours, so this runs one attempt at a time on one core,
optionally only inside a nightly WINDOW, and never needs more than one model in memory.

Modes:
  python worker.py                         run the queue loop (needs ML_API_BASE or API_BASE, and ML_WORKER_SECRET
                                           or RECITATION_WORKER_SECRET)
  python worker.py selftest a.wav s06 ...  score local clips against stanza ids, no DB or R2
  python worker.py selftest-full v.mp4     check one whole recital (lyrics, then gaze), no API

Whole-recital jobs also get a gaze check (gaze.py) after the lyrics check: how much of
the time the singer looked away from the camera, as a sign of reading the words. They also
send a sound fingerprint (audioprint.py) so the API can tell the same recording sent again.
"""
import hashlib
import hmac
import json
import math
import os
import random
import re
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import torch
import torchaudio
import torchaudio.functional as F

ENV = os.environ.get
MODEL_PATH = ENV("MODEL_PATH", "/models/mms_fa_int8.pt")
STANZAS_PATH = ENV("STANZAS_PATH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "stanzas.json"))
PASS_SCORE = float(ENV("PASS_SCORE", "-2.5"))
FAIL_SCORE = float(ENV("FAIL_SCORE", "-3.0"))
MIN_MARGIN = float(ENV("MIN_MARGIN", "1.0"))
DECOYS = int(ENV("DECOYS", "5"))
MAX_CLIP_SECONDS = float(ENV("MAX_CLIP_SECONDS", "40"))
MIN_CLIP_SECONDS = float(ENV("MIN_CLIP_SECONDS", "3"))
POLL_SECONDS = int(ENV("POLL_SECONDS", "60"))
WINDOW = ENV("WINDOW", "")                 # e.g. "00:00-07:00"; empty means always
WINDOW_TZ = ZoneInfo(ENV("WINDOW_TZ", "Asia/Kolkata"))
MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
SR = 16000
BLANK = 0
# Whole-recital jobs ("mode": "full"): one long recording, every stanza looked for.
MAX_FULL_SECONDS = float(ENV("MAX_FULL_SECONDS", "900"))      # 15 minutes
FULL_WINDOWS_S = [float(x) for x in ENV("FULL_WINDOWS_S", "16,24,32").split(",")]
FULL_HOP_S = float(ENV("FULL_HOP_S", "4"))
FULL_PASS_SHARE = float(ENV("FULL_PASS_SHARE", "0.7"))        # PASS: at least this share heard, mostly in order
FULL_FAIL_SHARE = float(ENV("FULL_FAIL_SHARE", "0.4"))        # FAIL: less than this share heard
FULL_ORDER_SHARE = float(ENV("FULL_ORDER_SHARE", "0.8"))      # "in order": this share of heard stanzas in sequence
FRAMES_PER_S = 50                                              # MMS emits one frame per 20 ms
KINDS = [k for k in ENV("KINDS", "recitation,classify").split(",") if k]  # job kinds to claim
GAZE = ENV("GAZE", "1") == "1"                                 # whole-recital jobs: also check where the singer looks

torch.set_num_threads(int(ENV("TORCH_THREADS", "1")))


def log(*a):
    print(datetime.now().isoformat(timespec="seconds"), *a, flush=True)


# ---------- text: stanza -> MMS character tokens ----------

def load_tokens():
    from uroman import Uroman
    uro = Uroman()
    vocab = torchaudio.pipelines.MMS_FA.get_dict(star=None)
    stanzas = json.load(open(STANZAS_PATH, encoding="utf-8"))

    def tokens_of(lines):
        s = unicodedata.normalize("NFC", "\n".join(lines)).replace("़", "").replace("ँ", "ं")
        s = re.sub(r"[।॥|.,;:!?'\"()\[\]\-–—…‘’]", " ", s)
        roman = uro.romanize_string(s, lcode="hin").lower()
        return [vocab[c] for c in re.sub(r"[^a-z']", "", roman) if c in vocab]

    return {s["id"]: tokens_of(s["lines"]) for s in stanzas}


# ---------- audio ----------

def decode_audio(path, max_seconds=MAX_CLIP_SECONDS):
    """Any video or audio file -> 16 kHz mono float32, first max_seconds only."""
    out = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", path, "-t", str(max_seconds),
         "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
        capture_output=True, timeout=600,
    )
    if out.returncode != 0:
        raise RuntimeError("ffmpeg could not read the clip: " + out.stderr.decode(errors="replace")[-300:])
    return np.frombuffer(out.stdout, dtype=np.int16).astype(np.float32) / 32768.0


class NoAudio(Exception):
    """The file has no sound track at all. Retrying cannot help, so it is never a "retry"."""


def has_audio(path):
    """True when ffprobe finds an audio stream, False when it finds none, None when it cannot tell."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path],
            capture_output=True, timeout=60,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    return bool(out.stdout.strip())


# ---------- scoring ----------

class Checker:
    def __init__(self):
        t0 = time.time()
        # int8 model built by tools/make_model.py; mmap keeps the file's pages out of anonymous memory.
        self.model = torch.load(MODEL_PATH, weights_only=False, mmap=True).eval()
        self.tokens = load_tokens()
        log(f"model and {len(self.tokens)} stanzas loaded in {time.time() - t0:.1f}s")

    def _score(self, logp, toks):
        if not toks or logp.shape[1] < len(toks):
            return -99.0
        try:
            ali, sc = F.forced_align(logp, torch.tensor([toks], dtype=torch.int32), blank=BLANK)
        except RuntimeError:
            return -99.0
        keep = ali[0] != BLANK
        return float(sc[0][keep].mean()) if keep.any() else -99.0

    def check(self, audio, stanza, seed):
        """One clip against its stanza and DECOYS others. Returns a RecitationClipResult dict."""
        seconds = len(audio) / SR
        if stanza not in self.tokens:
            return {"stanza": stanza, "outcome": "error", "detail": "Unknown stanza id"}
        if seconds < MIN_CLIP_SECONDS:
            return {"stanza": stanza, "outcome": "fail", "detail": f"Clip too short ({seconds:.1f} s)"}
        if float(np.abs(audio).max(initial=0.0)) < 1e-3:
            return {"stanza": stanza, "outcome": "fail", "detail": "No sound in the clip"}
        with torch.inference_mode():
            em, _ = self.model(torch.from_numpy(audio).unsqueeze(0))
            logp = torch.log_softmax(em, dim=-1)
        others = [s for s in self.tokens if s != stanza]
        decoys = random.Random(seed).sample(others, min(DECOYS, len(others)))
        own = self._score(logp, self.tokens[stanza])
        best = max(self._score(logp, self.tokens[d]) for d in decoys)
        margin = own - best
        if own > best and own > PASS_SCORE and margin >= MIN_MARGIN:
            outcome, detail = "pass", "Matches this stanza"
        elif own <= best or own < FAIL_SCORE:
            outcome = "fail"
            detail = "Another stanza fits this clip better" if own <= best else "Does not match this stanza"
        else:
            outcome, detail = "borderline", "Close call, needs a person to listen"
        return {"stanza": stanza, "outcome": outcome, "score": round(own, 3), "decoyMax": round(best, 3),
                "seconds": round(seconds, 1), "detail": detail}

    def check_full(self, audio):
        """One recording of the whole piece: which stanzas can be heard, and in what order.

        The emissions are computed once, in 30 s pieces. Then windows of FULL_WINDOWS_S
        seconds slide over them every FULL_HOP_S seconds, and every stanza is aligned to
        every window. A stanza is heard when, in its best window, it fits better than any
        other stanza and scores above PASS_SCORE (the same scale as the clip check); every
        other stanza is the decoy. Between FAIL_SCORE and PASS_SCORE it is borderline.
        Returns (outcome, results, in_order).
        """
        seconds = len(audio) / SR
        ids = list(self.tokens)
        if seconds < MIN_CLIP_SECONDS or float(np.abs(audio).max(initial=0.0)) < 1e-3:
            results = [{"stanza": s, "outcome": "fail", "detail": "No recitation could be heard"} for s in ids]
            return "failed", results, False
        chunks = []
        with torch.inference_mode():
            step = 30 * SR
            for i in range(0, len(audio), step):
                piece = audio[i:i + step]
                if len(piece) < SR // 2:
                    break
                em, _ = self.model(torch.from_numpy(piece).unsqueeze(0))
                chunks.append(torch.log_softmax(em, dim=-1))
        logp = torch.cat(chunks, dim=1)
        frames = logp.shape[1]

        best = {s: (-99.0, -99.0, 0.0) for s in ids}  # stanza -> (own score, best other in that window, start s)
        hop = max(1, int(FULL_HOP_S * FRAMES_PER_S))
        for w_s in FULL_WINDOWS_S:
            w = int(w_s * FRAMES_PER_S)
            starts = list(range(0, max(1, frames - w + 1), hop)) or [0]
            for st in starts:
                win = logp[:, st:st + w]
                scores = {s: self._score(win, self.tokens[s]) for s in ids}
                for s in ids:
                    other = max(v for k, v in scores.items() if k != s) if len(ids) > 1 else -99.0
                    if scores[s] > best[s][0]:
                        best[s] = (scores[s], other, st / FRAMES_PER_S)

        results, heard_at = [], []
        for order, s in enumerate(ids):
            own, other, at = best[s]
            mmss = f"{int(at // 60)}:{int(at % 60):02d}"
            if own > PASS_SCORE and own > other:
                outcome, detail = "pass", f"Heard at {mmss}"
                heard_at.append((at, order))
            elif own > FAIL_SCORE and own > other:
                outcome, detail = "borderline", f"Possibly at {mmss}, unclear"
            else:
                outcome, detail = "fail", "Not heard"
            results.append({"stanza": s, "outcome": outcome, "score": round(own, 3), "decoyMax": round(other, 3),
                            "seconds": round(at, 1), "detail": detail})

        # In order: the longest run of heard stanzas whose positions in the recording follow the piece.
        seq = [o for _, o in sorted(heard_at)]
        lis = []
        for x in seq:
            j = next((k for k, v in enumerate(lis) if v >= x), len(lis))
            lis[j:j + 1] = [x]
        in_order = bool(seq) and len(lis) / len(seq) >= FULL_ORDER_SHARE
        share = len(heard_at) / len(ids)
        if share >= FULL_PASS_SHARE and in_order:
            outcome = "passed"
        elif share < FULL_FAIL_SHARE:
            outcome = "failed"
        else:
            outcome = "review"
        return outcome, results, in_order


# ---------- queue, through the API (ML verifier contract v1) ----------
#
# The worker never touches the database: it leases the next job from the API, sends a
# heartbeat every HEARTBEAT_SECONDS while it works, and posts a CheckResult once:
#
#   POST /ml/v1/jobs/claim            {kinds: ["recitation"], max: 1}   -> 200 {jobs: [...]} or 204
#   POST /ml/v1/jobs/<jobId>/heartbeat {leaseToken}                      -> 409 once the lease is lost
#   POST /ml/v1/jobs/<jobId>/result    {leaseToken, result: CheckResult} -> first write wins
#
# Every call is signed: X-Tapatap-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + body)>.
# The video arrives as a signed link, so the worker holds no storage credentials. Our
# pass/fail thresholds live on the API; the worker reports metrics and a suggestion.

ML_API_BASE = (ENV("ML_API_BASE") or re.sub(r"/api/v1/?$", "", ENV("API_BASE", "http://127.0.0.1:3006/api/v1"))).rstrip("/")
# Tree/Paani check of every new video: its queue lives on the upload Worker, not on Vercel.
CLASSIFY_API_BASE = ENV("CLASSIFY_API_BASE", "https://ecocoin-uploads.dry-dew-f6f7.workers.dev").rstrip("/")
HEARTBEAT_SECONDS = int(ENV("HEARTBEAT_SECONDS", "300"))
MODEL_ID, MODEL_VERSION = "paani-mms-fa-int8", ENV("MODEL_VERSION", "1")


def worker_secret():
    return ENV("ML_WORKER_SECRET") or ENV("RECITATION_WORKER_SECRET", "")


class LeaseLost(Exception):
    """The API answered 409: the lease expired or another worker has the job."""


def sign(raw, secret, t=None):
    t = int(time.time()) if t is None else t
    mac = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    return f"t={t},v1={mac}"


def api(path, body=None, base=None):
    """Signed POST to the ML routes. Returns the reply's data, or None for 204."""
    raw = json.dumps(body or {}, ensure_ascii=False).encode()
    req = urllib.request.Request(
        f"{base or ML_API_BASE}{path}", method="POST", data=raw,
        headers={"X-Tapatap-Signature": sign(raw, worker_secret()), "Content-Type": "application/json",
                 "User-Agent": "recitation-worker"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            if r.status == 204:
                return None
            return json.loads(r.read())["data"]
    except urllib.error.HTTPError as e:
        text = e.read()[:300].decode(errors="replace")
        if e.code == 409:
            raise LeaseLost(text) from None
        raise RuntimeError(f"API {path} answered {e.code}: {text}") from None


def download(url, path):
    """Signed video link -> local file, refusing anything over 200 MB."""
    req = urllib.request.Request(url, headers={"User-Agent": "recitation-worker"})
    with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
        size = int(r.headers.get("Content-Length") or 0)
        if size > MAX_DOWNLOAD_BYTES:
            raise TooLarge("Video is larger than 200 MB")
        got = 0
        while chunk := r.read(1 << 20):
            got += len(chunk)
            if got > MAX_DOWNLOAD_BYTES:
                raise TooLarge("Video is larger than 200 MB")
            f.write(chunk)


class TooLarge(ValueError):
    """Retrying cannot help: a permanent error."""


def in_window(now=None):
    if not WINDOW:
        return True
    start, end = (datetime.strptime(x.strip(), "%H:%M").time() for x in WINDOW.split("-"))
    t = (now or datetime.now(WINDOW_TZ)).time()
    return start <= t < end if start < end else (t >= start or t < end)


_weights_sha = None


def weights_sha256():
    global _weights_sha
    if _weights_sha is None:
        h = hashlib.sha256()
        try:
            with open(MODEL_PATH, "rb") as f:
                while chunk := f.read(1 << 22):
                    h.update(chunk)
            _weights_sha = h.hexdigest()
        except OSError:
            _weights_sha = ""
    return _weights_sha


def utc_now():
    return datetime.now(ZoneInfo("UTC")).strftime("%Y-%m-%dT%H:%M:%SZ")


STATUS_OF = {"pass": "heard", "borderline": "weak", "fail": "missed", "error": "missed"}
OUTCOME_OF = {"passed": "PASS", "failed": "FAIL", "review": "UNCERTAIN"}


def per_stanza(results):
    out = []
    for i, r in enumerate(results, 1):
        own = r.get("score")
        item = {"index": i, "stanzaId": r["stanza"][:16], "status": STATUS_OF.get(r["outcome"], "missed"),
                "score": round(min(1.0, max(0.0, math.exp(own))), 3) if own is not None and own > -99 else 0.0}
        if own is not None:
            item["logScore"] = own
        if r.get("decoyMax") is not None:
            item["decoyMax"] = r["decoyMax"]
        if r["outcome"] in ("pass", "borderline") and r.get("seconds") is not None:
            item["startMs"] = int(r["seconds"] * 1000)
        out.append(item)
    return out


def reason_of(outcome, heard, total, in_order):
    if outcome == "passed":
        return "RECITAL_OK", f"{heard} of {total} stanzas heard, in order.", f"{total} में से {heard} छंद क्रम से सुने गए।"
    if heard == 0:
        return "NO_SPEECH", "No stanza of the recitation could be heard.", "पाठ का कोई छंद सुनाई नहीं दिया।"
    if outcome == "review" and not in_order:
        return "OUT_OF_ORDER", f"{heard} of {total} stanzas heard, not in the order of the piece.", f"{total} में से {heard} छंद सुने गए, पर क्रम से नहीं।"
    return "LOW_COVERAGE", f"Only {heard} of {total} stanzas were heard.", f"{total} में से केवल {heard} छंद सुने गए।"


def check_result(job_id, outcome, results, in_order, extra, raw, t0):
    heard = sum(r["outcome"] == "pass" for r in results)
    total = len(results)
    code, en, hi = reason_of(outcome, heard, total, in_order)
    metrics = {"kind": "recitation", "stanzasTotal": total, "stanzasHeard": heard,
               "coverage": round(heard / total, 4) if total else 0.0, "inOrder": bool(in_order),
               "perStanza": per_stanza(results), **extra}
    return {
        "contractVersion": "1", "jobId": job_id, "status": "completed",
        "result": {"suggestedOutcome": OUTCOME_OF[outcome], "score": metrics["coverage"],
                   "reasons": [{"code": code, "text": {"en": en, "hi": hi}}], "metrics": metrics, "flags": []},
        **footer(raw, t0),
    }


def no_audio_result(job_id, message, t0):
    return {
        "contractVersion": "1", "jobId": job_id, "status": "completed",
        "result": {"suggestedOutcome": "FAIL", "score": 0.0, "flags": ["NO_AUDIO_TRACK"],
                   "reasons": [{"code": "NO_SPEECH", "text": {"en": message, "hi": "इस वीडियो में आवाज़ नहीं है।"}}],
                   "metrics": {"kind": "recitation", "stanzasTotal": 0, "stanzasHeard": 0, "coverage": 0.0,
                               "inOrder": False, "perStanza": []}},
        **footer(message, t0),
    }


def error_result(job_id, status, code, message, t0):
    return {"contractVersion": "1", "jobId": job_id, "status": status,
            "error": {"code": code, "message": message[:1000]}, **footer(message, t0)}


def footer(raw, t0):
    ms = int((time.time() - t0) * 1000)
    w = weights_sha256()
    return {"model": {"id": MODEL_ID, "version": MODEL_VERSION, **({"weightsSha256": w} if w else {})},
            "rawOutputSha256": hashlib.sha256((raw if isinstance(raw, str) else json.dumps(raw, sort_keys=True)).encode()).hexdigest(),
            "timing": {"inferenceMs": ms}, "cost": {"cpuMs": ms}, "checkedAt": utc_now()}


class Heartbeat:
    """Extends the lease every HEARTBEAT_SECONDS while a job runs; stops when the lease is lost."""

    def __init__(self, job_id, token, base=None):
        self.job_id, self.token, self.base = job_id, token, base
        self.stop, self.lost = threading.Event(), False
        self.thread = threading.Thread(target=self._run, daemon=True)

    def _run(self):
        while not self.stop.wait(HEARTBEAT_SECONDS):
            try:
                api(f"/ml/v1/jobs/{self.job_id}/heartbeat", {"leaseToken": self.token}, self.base)
            except LeaseLost:
                self.lost = True
                log(f"lease lost for {self.job_id}")
                return
            except Exception as e:  # a missed heartbeat is not fatal; the lease is 30 min
                log(f"heartbeat failed for {self.job_id}: {type(e).__name__}: {str(e)[:200]}")

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.stop.set()


def media_error_code(e):
    if isinstance(e, urllib.error.HTTPError) and e.code in (401, 403, 404):
        return "MEDIA_EXPIRED_URL"
    if isinstance(e, (urllib.error.URLError, TimeoutError, subprocess.TimeoutExpired)):
        return "TIMEOUT"
    return "MEDIA_UNREADABLE"


def not_paani(results):
    """Same rule as the upload Worker's classify() (apps/upload-worker/src/checks.ts): tree or unsure."""
    total = len(results)
    heard = sum(r["outcome"] == "pass" for r in results)
    possible = sum(r["outcome"] in ("pass", "borderline") for r in results)
    return not total or possible / total < 0.1 or heard < 3


def tree_of(path, compare=None):
    """Tree check of a video that is not a Paani recital (tree.py). Never raises."""
    try:
        import tree
        return tree.check(path, compare)
    except Exception as e:
        return {"error": f"{type(e).__name__}: {str(e)[:200]}"}


def process_job(checker, leased, base=None):
    """One leased whole-recital job: one video, every stanza looked for, one CheckResult back.
    A "classify" job that is not a Paani recital also gets the tree check (metrics.tree)."""
    job_id, token = leased["jobId"], leased["leaseToken"]
    classify = leased.get("request", {}).get("kind") == "classify"
    compare = (leased.get("request", {}).get("task") or {}).get("compare")
    tree_res = None
    url = leased["request"]["evidence"][0]["url"]
    t0 = time.time()
    with Heartbeat(job_id, token, base) as hb:
        try:
            suffix = os.path.splitext(url.split("?")[0])[1] or ".mp4"
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "recital" + suffix)
                download(url, path)
                if has_audio(path) is False:
                    if classify:
                        tree_res = tree_of(path, compare)
                    raise NoAudio("the video has no sound track")
                audio = decode_audio(path, MAX_FULL_SECONDS)
                outcome, results, in_order = checker.check_full(audio)
                extra = {}
                print_b64 = audio_print_of(audio)
                del audio
                if print_b64:
                    extra["audioPrint"] = print_b64
                if classify and not_paani(results):
                    extra["tree"] = tree_res = tree_of(path, compare)
                elif GAZE and outcome != "failed":
                    extra["gaze"] = gaze_of(path, results)
            result = check_result(job_id, outcome, results, in_order, extra,
                                  {"outcome": outcome, "results": results, "inOrder": in_order}, t0)
        except NoAudio as e:
            # Not a retry: the API decides at once (fails it, or checks it under the event's tree option).
            result = no_audio_result(job_id, f"The video has no sound track ({e}).", t0)
            if tree_res is not None:
                result["result"]["metrics"]["tree"] = tree_res
        except TooLarge as e:
            result = error_result(job_id, "permanent_error", "MEDIA_UNREADABLE", str(e), t0)
        except Exception as e:
            result = error_result(job_id, "retryable_error", media_error_code(e), f"{type(e).__name__}: {str(e)[:300]}", t0)
    if hb.lost:
        log(f"recital {job_id}: lease lost while checking; result not sent")
        return
    try:
        saved = api(f"/ml/v1/jobs/{job_id}/result", {"leaseToken": token, "result": result}, base)
    except LeaseLost as e:
        log(f"recital {job_id}: result refused (409): {e}")
        return
    m = (result.get("result") or {}).get("metrics", {})
    log(f"recital {job_id} attempt {leased.get('attempt')}: {result['status']} "
        f"{(result.get('result') or {}).get('suggestedOutcome', (result.get('error') or {}).get('code'))} -> {saved['status']} "
        f"({m.get('stanzasHeard')}/{m.get('stanzasTotal')} heard, in order {m.get('inOrder')}, "
        f"gaze {m.get('gaze')}, tree {m.get('tree')}, {time.time() - t0:.0f}s)")


def audio_print_of(audio):
    """Sound fingerprint for "seen before?" on the API (see audioprint.py), or None.
    A fingerprint failure never costs the lyrics result."""
    try:
        import audioprint
        return audioprint.encode(audioprint.fingerprint(audio))
    except Exception as e:
        log(f"sound fingerprint failed: {type(e).__name__}: {str(e)[:200]}")
        return None


def gaze_of(path, results):
    """Gaze summary for a recital (see gaze.py). Runs after the lyrics check, so the two models
    are never in memory at the same time. A gaze failure never costs the lyrics result."""
    try:
        import gaze
        onsets = sorted(r["seconds"] for r in results if r["outcome"] == "pass" and "seconds" in r)
        return gaze.check(path, onsets)
    except Exception as e:
        return {"error": f"{type(e).__name__}: {str(e)[:200]}"}


def run():
    if len(worker_secret()) < 32:
        raise SystemExit("ML_WORKER_SECRET (or RECITATION_WORKER_SECRET) must be set, 32+ characters, the same value as the API's")
    checker = Checker()
    log(f"worker up (contract v1); api={ML_API_BASE} kinds={','.join(KINDS)} classify={CLASSIFY_API_BASE} window={WINDOW or 'always'} "
        f"pass>{PASS_SCORE} fail<{FAIL_SCORE} margin>={MIN_MARGIN}")
    while True:
        if not in_window():
            time.sleep(POLL_SECONDS)
            continue
        try:
            while in_window():
                # Submitted recitals first (Vercel); then "classify", a video that just landed in R2,
                # tree or Paani (upload Worker). Both run the same whole-recital stanza search.
                base, claimed = ML_API_BASE, None
                if "recitation" in KINDS:
                    claimed = api("/ml/v1/jobs/claim", {"kinds": ["recitation"], "max": 1})
                if (not claimed or not claimed.get("jobs")) and "classify" in KINDS:
                    base = CLASSIFY_API_BASE
                    claimed = api("/ml/v1/jobs/claim", {"kinds": ["classify"], "max": 1}, base)
                if not claimed or not claimed.get("jobs"):
                    break
                for leased in claimed["jobs"]:
                    process_job(checker, leased, base)
        except Exception:
            log("loop error:\n" + traceback.format_exc())
        time.sleep(POLL_SECONDS)


def selftest(args):
    checker = Checker()
    for path, stanza in zip(args[0::2], args[1::2]):
        t0 = time.time()
        r = checker.check(decode_audio(path), stanza, seed=f"selftest:{stanza}")
        print(json.dumps({**r, "wall_s": round(time.time() - t0, 1)}, ensure_ascii=False))


def selftest_full(path):
    checker = Checker()
    t0 = time.time()
    audio = decode_audio(path, MAX_FULL_SECONDS)
    outcome, results, in_order = checker.check_full(audio)
    heard = sum(r["outcome"] == "pass" for r in results)
    print(json.dumps({"outcome": outcome, "heard": heard, "total": len(results), "inOrder": in_order,
                      "gaze": gaze_of(path, results) if GAZE else None,
                      "audioPrintFrames": len(audio_print_of(audio) or "") * 3 // 16,
                      "audio_s": round(len(audio) / SR, 1), "wall_s": round(time.time() - t0, 1),
                      "results": [{k: r[k] for k in ("stanza", "outcome", "score", "decoyMax", "seconds") if k in r} for r in results]},
                     ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "selftest-full":
        selftest_full(sys.argv[2])
    elif len(sys.argv) > 1 and sys.argv[1] == "selftest":
        selftest(sys.argv[2:])
    else:
        run()
