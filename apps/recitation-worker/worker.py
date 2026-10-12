"""Paani Baawni recitation checker.

Claims queued rows from public.recitation_attempts, downloads each clip from R2, and checks
that the clip is the stanza it claims to be, by forced alignment (Meta MMS, int8, CPU only).

For each clip the stanza's own text is aligned to the audio, and so are DECOYS other stanzas.
Score = mean log-probability of the aligned characters. A clip passes when
  own score > every decoy's score, own > PASS_SCORE, and own - best decoy >= MIN_MARGIN.
It fails when a decoy fits at least as well, or own < FAIL_SCORE. Anything between is
borderline and goes to an officer. Measured on the anthem video (29 stanzas, music
included): own scores -1.53 .. -0.16, decoys never above -3.0.

The result promise to the user is 24 hours, so this runs one attempt at a time on one core,
optionally only inside a nightly WINDOW, and never needs more than one model in memory.

Modes:
  python worker.py                         run the queue loop (needs DATABASE_URL and R2_*)
  python worker.py selftest a.wav s06 ...  score local clips against stanza ids, no DB or R2
"""
import io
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
MAX_TRIES = int(ENV("MAX_TRIES", "3"))
CLAIM_TIMEOUT_MIN = int(ENV("CLAIM_TIMEOUT_MIN", "30"))
POLL_SECONDS = int(ENV("POLL_SECONDS", "60"))
WINDOW = ENV("WINDOW", "")                 # e.g. "00:00-07:00"; empty means always
WINDOW_TZ = ZoneInfo(ENV("WINDOW_TZ", "Asia/Kolkata"))
MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
SR = 16000
BLANK = 0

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

def decode_audio(path):
    """Any video or audio file -> 16 kHz mono float32, first MAX_CLIP_SECONDS only."""
    out = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", path, "-t", str(MAX_CLIP_SECONDS),
         "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
        capture_output=True, timeout=120,
    )
    if out.returncode != 0:
        raise RuntimeError("ffmpeg could not read the clip: " + out.stderr.decode(errors="replace")[-300:])
    return np.frombuffer(out.stdout, dtype=np.int16).astype(np.float32) / 32768.0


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


# ---------- queue ----------

CLAIM_SQL = """
update public.recitation_attempts
   set status = 'processing', claimed_at = now(), tries = tries + 1, updated_at = now()
 where id = (
   select id from public.recitation_attempts
    where status = 'queued'
       or (status = 'processing' and claimed_at < now() - make_interval(mins => %s))
    order by submitted_at nulls last
    limit 1
    for update skip locked)
returning id, stanzas, clips, tries
"""

FINISH_SQL = """
update public.recitation_attempts
   set status = %s, results = %s::jsonb, last_error = %s, checked_at = now(),
       claimed_at = null, updated_at = now()
 where id = %s and status = 'processing'
"""


def r2_client():
    import boto3
    from botocore.config import Config
    endpoint = ENV("R2_ENDPOINT") or f"https://{ENV('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com"
    return boto3.client("s3", endpoint_url=endpoint, region_name="auto",
                        aws_access_key_id=ENV("R2_ACCESS_KEY_ID"),
                        aws_secret_access_key=ENV("R2_SECRET_ACCESS_KEY"),
                        config=Config(retries={"max_attempts": 3}, connect_timeout=20, read_timeout=120))


def in_window(now=None):
    if not WINDOW:
        return True
    start, end = (datetime.strptime(x.strip(), "%H:%M").time() for x in WINDOW.split("-"))
    t = (now or datetime.now(WINDOW_TZ)).time()
    return start <= t < end if start < end else (t >= start or t < end)


def overall(results):
    outcomes = {r["outcome"] for r in results}
    if "error" in outcomes:
        return None                    # retry, or review after MAX_TRIES
    if "borderline" in outcomes:
        return "review"
    if "fail" in outcomes:
        return "failed"
    return "passed"


def process(conn, s3, checker, row):
    attempt_id, stanzas, clips, tries = row
    bucket = ENV("R2_VIDEO_BUCKET")
    results = []
    for clip in clips:
        stanza, key = clip["stanza"], clip["key"]
        try:
            head = s3.head_object(Bucket=bucket, Key=key)
            if head["ContentLength"] > MAX_DOWNLOAD_BYTES:
                results.append({"stanza": stanza, "outcome": "fail", "detail": "Clip is larger than 200 MB"})
                continue
            with tempfile.NamedTemporaryFile(suffix=os.path.splitext(key)[1] or ".mp4") as f:
                s3.download_fileobj(bucket, key, f)
                f.flush()
                audio = decode_audio(f.name)
            results.append(checker.check(audio, stanza, seed=f"{attempt_id}:{stanza}"))
        except Exception as e:  # one bad clip must not lose the others' results
            results.append({"stanza": stanza, "outcome": "error", "detail": f"{type(e).__name__}: {str(e)[:200]}"})

    status = overall(results)
    error = None
    if status is None:
        error = "; ".join(r["detail"] for r in results if r["outcome"] == "error")
        status = "queued" if tries < MAX_TRIES else "review"
    with conn.cursor() as cur:
        cur.execute(FINISH_SQL, (status, json.dumps(results), error, attempt_id))
    conn.commit()
    log(f"attempt {attempt_id}: {status} ({', '.join(r['stanza'] + '=' + r['outcome'] for r in results)})")


def run():
    import psycopg
    checker = Checker()
    s3 = r2_client()
    log(f"worker up; window={WINDOW or 'always'} pass>{PASS_SCORE} fail<{FAIL_SCORE} margin>={MIN_MARGIN}")
    while True:
        if not in_window():
            time.sleep(POLL_SECONDS)
            continue
        try:
            with psycopg.connect(ENV("DATABASE_URL"), autocommit=False, prepare_threshold=None) as conn:
                while in_window():
                    with conn.cursor() as cur:
                        cur.execute(CLAIM_SQL, (CLAIM_TIMEOUT_MIN,))
                        row = cur.fetchone()
                    conn.commit()
                    if not row:
                        break
                    process(conn, s3, checker, row)
        except Exception:
            log("loop error:\n" + traceback.format_exc())
        time.sleep(POLL_SECONDS)


def selftest(args):
    checker = Checker()
    for path, stanza in zip(args[0::2], args[1::2]):
        t0 = time.time()
        r = checker.check(decode_audio(path), stanza, seed=f"selftest:{stanza}")
        print(json.dumps({**r, "wall_s": round(time.time() - t0, 1)}, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "selftest":
        selftest(sys.argv[2:])
    else:
        run()
