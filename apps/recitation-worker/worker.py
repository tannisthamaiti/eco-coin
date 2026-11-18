"""Paani Baawni recitation checker.

Asks the eco-coin API for the next submitted recitation, downloads each clip from its public
URL, and checks that the clip is the stanza it claims to be, by forced alignment (Meta MMS,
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
  python worker.py                         run the queue loop (needs API_BASE and RECITATION_WORKER_SECRET)
  python worker.py selftest a.wav s06 ...  score local clips against stanza ids, no DB or R2
  python worker.py selftest-full v.mp4     check one whole recital (lyrics, then gaze), no API

Whole-recital jobs also get a gaze check (gaze.py) after the lyrics check: how much of
the time the singer looked away from the camera, as a sign of reading the words. They also
send a sound fingerprint (audioprint.py) so the API can tell the same recording sent again.
"""
import json
import os
import random
import re
import subprocess
import sys
import tempfile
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


# ---------- queue, through the API ----------
#
# The worker never touches the database: it asks the API for the next job and posts the
# result back (POST /recitations/worker/claim, POST /recitations/worker/:id/result), with
# RECITATION_WORKER_SECRET as a bearer token. Clips arrive as public URLs, so the worker
# holds no storage credentials either.

API_BASE = ENV("API_BASE", "http://127.0.0.1:3006/api/v1").rstrip("/")


def api(path, body=None):
    req = urllib.request.Request(
        f"{API_BASE}{path}", method="POST",
        data=json.dumps(body or {}).encode(),
        headers={"Authorization": f"Bearer {ENV('RECITATION_WORKER_SECRET', '')}",
                 "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())["data"]
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"API {path} answered {e.code}: {e.read()[:300].decode(errors='replace')}") from None


def download(url, path):
    """Public clip URL -> local file, refusing anything over 200 MB."""
    req = urllib.request.Request(url, headers={"User-Agent": "recitation-worker"})
    with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
        size = int(r.headers.get("Content-Length") or 0)
        if size > MAX_DOWNLOAD_BYTES:
            raise ValueError("Clip is larger than 200 MB")
        got = 0
        while chunk := r.read(1 << 20):
            got += len(chunk)
            if got > MAX_DOWNLOAD_BYTES:
                raise ValueError("Clip is larger than 200 MB")
            f.write(chunk)


def in_window(now=None):
    if not WINDOW:
        return True
    start, end = (datetime.strptime(x.strip(), "%H:%M").time() for x in WINDOW.split("-"))
    t = (now or datetime.now(WINDOW_TZ)).time()
    return start <= t < end if start < end else (t >= start or t < end)


def overall(results):
    outcomes = {r["outcome"] for r in results}
    if "error" in outcomes:
        return "retry"                 # the API re-queues it, or sends it to an officer after too many tries
    if "borderline" in outcomes:
        return "review"
    if "fail" in outcomes:
        return "failed"
    return "passed"


def process_full(checker, job):
    """A whole-recital job: one video, every stanza looked for."""
    url = job["clips"][0]["url"]
    t0 = time.time()
    try:
        suffix = os.path.splitext(url.split("?")[0])[1] or ".mp4"
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "recital" + suffix)
            download(url, path)
            if has_audio(path) is False:
                raise NoAudio("the video has no sound track")
            audio = decode_audio(path, MAX_FULL_SECONDS)
            outcome, results, in_order = checker.check_full(audio)
            print_b64 = audio_print_of(audio)
            del audio
            body = {"outcome": outcome, "results": results, "inOrder": in_order}
            if print_b64:
                body["audioPrint"] = print_b64
            if GAZE and outcome != "failed":
                body["gaze"] = gaze_of(path, results)
    except NoAudio as e:
        # Not a retry: the API decides at once (fails it, or checks it under the event's tree option).
        body = {"outcome": "failed", "results": [], "error": f"NO_AUDIO: {e}"}
    except Exception as e:
        body = {"outcome": "retry", "results": [], "error": f"{type(e).__name__}: {str(e)[:300]}"}
    saved = api(f"/recitations/worker/{job['id']}/result", body)
    heard = sum(r["outcome"] == "pass" for r in body["results"])
    log(f"recital {job['id']}: {body['outcome']} -> {saved['status']} "
        f"({heard}/{len(body['results'])} heard, in order {body.get('inOrder')}, "
        f"gaze {body.get('gaze')}, sound print {len(body.get('audioPrint', '')) * 3 // 16} frames, "
        f"{time.time() - t0:.0f}s)")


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


def process(checker, job):
    if job.get("mode") == "full":
        return process_full(checker, job)
    results = []
    for clip in job["clips"]:
        stanza, url = clip["stanza"], clip["url"]
        try:
            suffix = os.path.splitext(url.split("?")[0])[1] or ".mp4"
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "clip" + suffix)
                download(url, path)
                audio = decode_audio(path)
            results.append(checker.check(audio, stanza, seed=f"{job['id']}:{stanza}"))
        except Exception as e:  # one bad clip must not lose the others' results
            results.append({"stanza": stanza, "outcome": "error", "detail": f"{type(e).__name__}: {str(e)[:200]}"})

    outcome = overall(results)
    error = "; ".join(r["detail"] for r in results if r["outcome"] == "error")[:1000] or None
    body = {"outcome": outcome, "results": results}
    if error:
        body["error"] = error
    saved = api(f"/recitations/worker/{job['id']}/result", body)
    log(f"attempt {job['id']}: {outcome} -> {saved['status']} "
        f"({', '.join(r['stanza'] + '=' + r['outcome'] for r in results)})")


def run():
    if len(ENV("RECITATION_WORKER_SECRET", "")) < 32:
        raise SystemExit("RECITATION_WORKER_SECRET must be set (32+ characters), the same value as the API's")
    checker = Checker()
    log(f"worker up; api={API_BASE} window={WINDOW or 'always'} "
        f"pass>{PASS_SCORE} fail<{FAIL_SCORE} margin>={MIN_MARGIN}")
    while True:
        if not in_window():
            time.sleep(POLL_SECONDS)
            continue
        try:
            while in_window():
                job = api("/recitations/worker/claim")
                if not job:
                    break
                process(checker, job)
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
