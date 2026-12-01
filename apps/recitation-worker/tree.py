"""Tree check for a video that is not a Paani recital (Tannistha, 2026-12-01: Cerebras from hel1).

Takes FRAMES evenly spaced frames with ffmpeg and asks the Cerebras vision model whether they show
a tree planting, with the same system rules as the verifier's tree check (tree_system.md is a copy
of apps/api/verifier-catalog/tree_plantation/v2/system.md) and a general, drive-free prompt
(tree_prompt.md). Returns {"result": PASS|FAIL|UNCERTAIN, "score", "count", "reasons", "findings", "species",
"speciesConfidence", "samePlant" (all frames show the same plant and place), "samePlantNote", "model", "frames"} or {"error": "..."}; it never raises, so a tree-check failure never costs the
classification.
"""
from datetime import datetime, timezone
import base64
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request

ENV = os.environ.get
HERE = os.path.dirname(os.path.abspath(__file__))
ENDPOINT = "https://api.cerebras.ai/v1/chat/completions"
MODEL = ENV("CEREBRAS_VISION_MODEL", "qwen-3.8-27b")
FRAMES = int(ENV("TREE_FRAMES", "4"))
WIDTH = 768


def _duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, timeout=60)
    try:
        return float(out.stdout.strip() or 0)
    except ValueError:
        return 0.0


def frames(path, n=FRAMES):
    """n JPEG frames (bytes), evenly spaced; fewer if the video is too short or a frame cannot be read."""
    dur = _duration(path)
    times = [dur * (i + 0.5) / n for i in range(n)] if dur > 0 else [0.0]
    out = []
    for t in times:
        r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                            "-vf", f"scale='min({WIDTH},iw)':-2", "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "-"],
                           capture_output=True, timeout=120)
        if r.returncode == 0 and r.stdout:
            out.append(r.stdout)
    return out


def dhash(path, t):
    """64-bit difference hash of the frame at t seconds, as 16 hex digits, or None."""
    r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                        "-vf", "scale=9:8,format=gray", "-f", "rawvideo", "-"], capture_output=True, timeout=120)
    px = r.stdout
    if r.returncode != 0 or len(px) < 72:
        return None
    bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (px[y * 9 + x] > px[y * 9 + x + 1])
    return f"{bits:016x}"


def hashes(path, n=FRAMES):
    dur = _duration(path)
    times = [dur * (i + 0.5) / n for i in range(n)] if dur > 0 else [0.0]
    return [h for h in (dhash(path, t) for t in times) if h]


REUSE_BITS = int(ENV("TREE_REUSE_BITS", "6"))   # frames this close (of 64 bits) count as the same footage


def reuse_of(mine, past):
    """The closest earlier upload by fingerprint: (uploadId, bits) or (None, None)."""
    best = (None, None)
    for p in past or []:
        for a in mine:
            for b in p.get("hashes") or []:
                try:
                    d = bin(int(a, 16) ^ int(b, 16)).count("1")
                except ValueError:
                    continue
                if best[1] is None or d < best[1]:
                    best = (p.get("uploadId"), d)
    return best


def _get(url, limit=3 * 1024 * 1024):
    req = urllib.request.Request(url, headers={"User-Agent": "recitation-worker"})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = r.read(limit + 1)
    return data if 0 < len(data) <= limit else None


def _put_jpeg(url, data):
    req = urllib.request.Request(url, data=data, method="PUT", headers={"Content-Type": "image/jpeg", "User-Agent": "recitation-worker"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return 200 <= r.status < 300


def _parse(text):
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
    start, end = text.find("{"), text.rfind("}")
    return json.loads(text[start:end + 1])


# qwen-3.8-27b spends hidden reasoning tokens before the JSON; 3000 ran out on a real 4-frame video
# (finish_reason "length", no content). Start at TREE_MAX_TOKENS, retry once with double on "length".
MAX_TOKENS = int(ENV("TREE_MAX_TOKENS", "12000"))


def _ask(system, user_parts, key, max_tokens=MAX_TOKENS):
    body = json.dumps({"model": MODEL, "max_tokens": max_tokens, "temperature": 0,
                       "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_parts}]}).encode()
    last = None
    for attempt in (1, 2):
        req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
            "Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "recitation-worker"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            last = f"Cerebras answered {e.code}: {e.read()[:200].decode(errors='replace')}"
            if e.code not in (502, 503, 504) or attempt == 2:
                raise RuntimeError(last) from None
            time.sleep(1.5)
    raise RuntimeError(last or "Cerebras did not answer")


GROWTH = ("grown", "same", "smaller", "gone", "unclear")


def _age(at, now=None):
    """'uploaded 2026-11-20, 11 days before this one' from ISO times; plain wording when unknown."""
    try:
        a = datetime.fromisoformat(str(at).replace("Z", "+00:00"))
        n = datetime.fromisoformat(str(now).replace("Z", "+00:00")) if now else datetime.now(timezone.utc)
        d = (n - a).days
        return f"uploaded {a.date().isoformat()}, " + ("the same day as this one" if d < 1 else f"{d} day{'s' if d != 1 else ''} before this one")
    except Exception:
        return "uploaded earlier (date unknown)"


def _growth(v, earlier):
    """Growth versus the earlier upload the model picked as the same plant (compareWith, 1-based)."""
    if not earlier:
        return {"growth": None, "growthNote": "", "growthComparedWith": None, "daysSinceCompared": None}
    g = str(v.get("growth") or "").lower()
    i = v.get("compareWith")
    p = earlier[int(i) - 1][0] if isinstance(i, (int, float)) and 1 <= int(i) <= len(earlier) else None
    days = None
    if p and p.get("at"):
        try:
            days = (datetime.now(timezone.utc) - datetime.fromisoformat(str(p["at"]).replace("Z", "+00:00"))).days
        except Exception:
            days = None
    return {"growth": g if g in GROWTH and p else None, "growthNote": str(v.get("growthNote") or "")[:300],
            "growthComparedWith": p.get("uploadId") if p else None, "daysSinceCompared": days}


def check(path, compare=None):
    """compare (from the claim, only when the upload has an accountNumber):
    {"past": [{"uploadId", "frameUrl", "hashes"}], "frameUpload": {"url", "key"}}."""
    compare = compare or {}
    past = (compare.get("past") or [])[:3]
    key = ENV("CEREBRAS_API_KEY", "")
    if not key:
        return {"error": "CEREBRAS_API_KEY is not set on this worker"}
    try:
        jpegs = frames(path)
        if not jpegs:
            return {"error": "No frame could be read from the video"}
        system = open(os.path.join(HERE, "tree_system.md"), encoding="utf-8").read()
        prompt = open(os.path.join(HERE, "tree_prompt.md"), encoding="utf-8").read().replace("{{frames}}", str(len(jpegs)))
        img = lambda j: {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(j).decode()}}
        mine = hashes(path)
        reused, bits = reuse_of(mine, past)
        frame_uploaded = False
        up = compare.get("frameUpload") or {}
        if up.get("url"):
            try:
                frame_uploaded = _put_jpeg(up["url"], jpegs[len(jpegs) // 2])
            except Exception:
                frame_uploaded = False
        earlier = []  # (upload, jpeg), oldest first
        for p in past:
            try:
                j = _get(p["frameUrl"]) if p.get("frameUrl") else None
            except Exception:
                j = None
            if j:
                earlier.append((p, j))
        parts = [{"type": "text", "text": prompt}] + [img(j) for j in jpegs]
        if earlier:
            parts.append({"type": "text", "text": (
                f"The next {len(earlier)} picture(s) are from EARLIER uploads by the same person, one frame each, oldest first. "
                "Do not count them. Use them only for samePlaceAsBefore, growth and compareWith.")})
            for i, (p, j) in enumerate(earlier, 1):
                parts.append({"type": "text", "text": f"Earlier picture {i}: {_age(p.get('at'), compare.get('now'))}."})
                parts.append(img(j))
        body = _ask(system, parts, key)
        choice = (body.get("choices") or [{}])[0]
        if not (choice.get("message") or {}).get("content") and choice.get("finish_reason") == "length":
            body = _ask(system, parts, key, MAX_TOKENS * 2)
            choice = (body.get("choices") or [{}])[0]
        answer = (choice.get("message") or {}).get("content")
        if not answer:
            used = (body.get("usage") or {}).get("completion_tokens")
            return {"error": "Cerebras returned no answer" + (f" (token budget, {used} tokens used)" if choice.get("finish_reason") == "length" else "")}
        v = _parse(answer)
        result = str(v.get("result", "")).upper()
        if result not in ("PASS", "FAIL", "UNCERTAIN"):
            result = "UNCERTAIN"
        count = v.get("count")
        return {
            "result": result,
            "score": max(0.0, min(1.0, float(v.get("score") or 0))),
            "count": int(count) if isinstance(count, (int, float)) else None,
            "reasons": [str(x)[:300] for x in (v.get("reasons") or [])][:5],
            "findings": [str(x)[:300] for x in (v.get("findings") or [])][:5],
            "species": (str(v["species"])[:120] if v.get("species") else None),
            "speciesConfidence": max(0.0, min(1.0, float(v.get("speciesConfidence") or 0))),
            "samePlant": v.get("samePlant") if isinstance(v.get("samePlant"), bool) else None,
            "samePlantNote": str(v.get("samePlantNote") or "")[:300],
            "samePlaceAsBefore": (v.get("samePlaceAsBefore") if earlier and isinstance(v.get("samePlaceAsBefore"), bool) else None),
            "samePlaceNote": (str(v.get("samePlaceNote") or "")[:300] if earlier else ""),
            **_growth(v, earlier),
            "comparedWith": len(earlier),
            "reusedUploadId": reused if bits is not None and bits <= REUSE_BITS else None,
            "reuseBits": bits,
            "hashes": mine,
            "frameUploaded": frame_uploaded,
            "model": body.get("model") or MODEL,
            "frames": len(jpegs),
        }
    except Exception as e:
        return {"error": f"{type(e).__name__}: {str(e)[:300]}"}
