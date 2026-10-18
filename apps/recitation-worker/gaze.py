"""Gaze check: does the singer look away (down or sideways) while reciting?

Runs after the lyrics check on the same video, CPU only. Samples frames with ffmpeg,
runs MediaPipe Face Landmarker, and summarises how much of the time the singer looked
away from their own usual direction. Reading from paper or a phone shows up as long
or repeated glances down or to the side, often just before a stanza starts.

This never fails a recitation by itself: a high share of looking away turns a PASS into
UNCERTAIN so an officer watches it. Thresholds are first guesses from open test videos
(intel-iot-devkit head-pose clips), not yet calibrated on real reading vs memory.
"""
import os
import subprocess
import time

import mediapipe as mp
import numpy as np

ENV = os.environ.get
GAZE_MODEL_PATH = ENV("GAZE_MODEL_PATH", "/app/face_landmarker.task")
GAZE_FPS = float(ENV("GAZE_FPS", "3"))
GAZE_AWAY_FLAG_PCT = float(ENV("GAZE_AWAY_FLAG_PCT", "35"))     # looking away this share of the time -> flag
GAZE_MIN_FACE_PCT = float(ENV("GAZE_MIN_FACE_PCT", "50"))       # below this the gaze can't be judged

# Eye blendshapes are relative to the head, so a singer who tilts their head
# up while keeping their eyes on the camera scores high on eyeLookDown. Gaze is
# therefore head angle plus eye angle, with eye scores mapped to degrees.
EYE_GAIN_DEG = 30     # eye blendshape 1.0 ~ this many degrees
DOWN_DEG = 15         # net gaze this far below the singer's usual direction = looking down
SIDE_DEG = 20         # net gaze this far left/right = looking sideways
BLINK = 0.5           # eyeBlink above this = eyes closed
LID_LOW = 0.35        # lids half shut: eye direction unreliable, use head only
SMOOTH_S = 1.0        # away must persist this long (filters blinks)
PRE_LINE_S = 1.5      # window before a stanza start to look for a glance


def frames(video, fps, width=480):
    """Yield (t_seconds, rgb_frame) by piping raw frames out of ffmpeg."""
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "csv=p=0", video],
        capture_output=True, text=True, check=True).stdout.strip().split(",")
    if len(probe) < 2:  # audio-only upload: no picture to check
        return
    w0, h0 = int(probe[0]), int(probe[1])
    w = min(width, w0) // 2 * 2
    h = int(round(h0 * w / w0)) // 2 * 2
    proc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", video, "-vf", f"fps={fps},scale={w}:{h}",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    n = 0
    while True:
        buf = proc.stdout.read(w * h * 3)
        if len(buf) < w * h * 3:
            break
        yield n / fps, np.frombuffer(buf, np.uint8).reshape(h, w, 3)
        n += 1
    proc.wait()


def head_angles_deg(matrix):
    """(pitch, yaw) from the 4x4 facial transformation matrix.
    pitch > 0 = head down; yaw sign matches eye_yaw below."""
    r = np.asarray(matrix)[:3, :3]
    pitch = np.degrees(np.arctan2(-r[1, 2], r[2, 2]))
    yaw = np.degrees(np.arcsin(np.clip(r[0, 2], -1, 1)))
    return float(pitch), float(yaw)


def analyse(video, fps, model):
    opts = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_faces=1,
        output_face_blendshapes=True,
        output_facial_transformation_matrixes=True)
    rows = []
    with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as lm:
        for t, rgb in frames(video, fps):
            res = lm.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)),
                int(t * 1000))
            if not res.face_blendshapes:
                rows.append({"t": round(t, 2), "face": 0})
                continue
            b = {c.category_name: c.score for c in res.face_blendshapes[0]}
            pitch, yaw = head_angles_deg(res.facial_transformation_matrixes[0])
            eye_down = ((b["eyeLookDownLeft"] + b["eyeLookDownRight"])
                        - (b["eyeLookUpLeft"] + b["eyeLookUpRight"])) / 2
            # one eye looks out while the other looks in = both turn one way
            eye_yaw = ((b["eyeLookOutLeft"] + b["eyeLookInRight"])
                       - (b["eyeLookOutRight"] + b["eyeLookInLeft"])) / 2
            blink = (b["eyeBlinkLeft"] + b["eyeBlinkRight"]) / 2
            eyes_ok = blink < LID_LOW
            row = {
                "t": round(t, 2), "face": 1, "blink": blink,
                "pitch": pitch, "yaw": yaw, "eye_down": eye_down, "eye_yaw": eye_yaw,
                "gaze_down": pitch + (EYE_GAIN_DEG * eye_down if eyes_ok else 0),
                "gaze_side": yaw + (EYE_GAIN_DEG * eye_yaw if eyes_ok else 0),
            }
            row["closed"] = int(blink > BLINK)
            rows.append(row)
    return rows


def mark_away(rows):
    """Flag frames whose gaze is off the singer's own usual direction.

    Camera height and placement differ per student, so 'at the camera' is the
    median gaze of the video, not 0 degrees. Someone who looks down the whole
    time shows up in the summary's median_gaze_down instead."""
    face = [r for r in rows if r["face"]]
    if not face:
        return
    base_d = float(np.median([r["gaze_down"] for r in face]))
    base_s = float(np.median([r["gaze_side"] for r in face]))
    for r in face:
        r["rel_down"] = r["gaze_down"] - base_d
        r["rel_side"] = r["gaze_side"] - base_s
        closed = r["closed"]
        # half-shut lids while the head points down still count as looking down
        r["away_raw"] = int((not closed or r["pitch"] - base_d > DOWN_DEG) and (
            r["rel_down"] > DOWN_DEG or abs(r["rel_side"]) > SIDE_DEG))


def smooth(rows, fps):
    """away = away_raw held for at least SMOOTH_S seconds."""
    k = max(1, int(round(SMOOTH_S * fps)))
    raw = [r.get("away_raw", 0) for r in rows]
    away = [0] * len(raw)
    i = 0
    while i < len(raw):
        if raw[i]:
            j = i
            while j < len(raw) and raw[j]:
                j += 1
            if j - i >= k:
                away[i:j] = [1] * (j - i)
            i = j
        else:
            i += 1
    for r, a in zip(rows, away):
        r["away"] = a


def summarise(rows, fps, onsets):
    face = [r for r in rows if r["face"]]
    s = {
        "frames": len(rows), "fps": fps,
        "face_visible_pct": round(100 * len(face) / max(1, len(rows)), 1),
        "looking_away_pct": round(100 * sum(r["away"] for r in face) / max(1, len(face)), 1),
        "eyes_closed_pct": round(100 * sum(r["closed"] for r in face) / max(1, len(face)), 1),
        "median_gaze_down_deg": round(float(np.median([r["gaze_down"] for r in face])), 1) if face else None,
        "median_gaze_side_deg": round(float(np.median([r["gaze_side"] for r in face])), 1) if face else None,
    }
    if onsets:
        hits = 0
        for t0 in onsets:
            win = [r for r in face if t0 - PRE_LINE_S <= r["t"] <= t0]
            hits += any(r["away_raw"] for r in win)
        s["lines"] = len(onsets)
        s["lines_with_glance_pct"] = round(100 * hits / len(onsets), 1)
    return s


def check(video, onsets=None, fps=GAZE_FPS, model=GAZE_MODEL_PATH):
    """Summary dict for the worker result. onsets: stanza start times (s) from the lyrics check.

    flag is True when the singer looked away for GAZE_AWAY_FLAG_PCT or more of the time
    while their face was visible; noFace is True when the face was too rarely visible to judge."""
    t0 = time.time()
    rows = analyse(video, fps, model)
    mark_away(rows)
    smooth(rows, fps)
    s = summarise(rows, fps, onsets)
    out = {
        "facePct": s["face_visible_pct"],
        "awayPct": s["looking_away_pct"],
        "eyesClosedPct": s["eyes_closed_pct"],
        "medianDownDeg": s["median_gaze_down_deg"],
        "seconds": round(time.time() - t0, 1),
    }
    if "lines_with_glance_pct" in s:
        out["stanzaGlancePct"] = s["lines_with_glance_pct"]
    out["noFace"] = out["facePct"] < GAZE_MIN_FACE_PCT
    out["flag"] = not out["noFace"] and out["awayPct"] >= GAZE_AWAY_FLAG_PCT
    return out
