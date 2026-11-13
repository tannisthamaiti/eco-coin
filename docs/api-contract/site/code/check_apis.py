"""Eco-coin check APIs: photo check, video check, recital check and resubmission.

One focused contract over the routes that upload evidence, check it (Cerebras
LLM/vision for photos and video frames, the Hetzner CPU speech-to-text worker for
the Paani Baawni recital) and resubmit it. The Help Chat routes are included at
the end because they also call Cerebras.

Read from branch verifier-r2 @ 1345b6b (Express API and Vercel trial) and
help-chat @ a8caf11. Models and signatures are reused from ecocoin_api.py,
verifier_trial.py and help_chat.py, so there is one source of truth. Every route
returns 501 (contract only).

The routes live on three hosts, so each operation carries its own `servers`
entry. Paths are relative to that server.

How the pieces fit:
- **Photo check**: upload the photo, submit, read the verdict. Cerebras judges it.
- **Video check**: upload the video in parts to R2, submit (the app also sends
  3 frames). The Express API measures the video (media.video) and Cerebras
  judges the frames.
- **Recital check**: upload the whole recital video, then submit with a drive
  option whose `check` is "recitation". The submit returns `checking`. The
  Hetzner worker claims the job, runs speech-to-text on CPU (no Cerebras) and
  posts the result. The app polls status until it is `checked` (up to 24 h).
- **Resubmission**: sending the same body again returns the stored result, and
  different data under a used seqNum gets 409. A new attempt is the next seqNum
  (verifier) or a new round (Express API). On the Express API, a PENDING round
  can also be edited in place (PATCH). Status re-runs a check that stalled.
"""
from __future__ import annotations

import json
import pathlib

from fastapi import APIRouter, FastAPI
from fastapi.routing import APIRoute

import ecocoin_api as api
import help_chat as hc
import verifier_trial as trial

API = {"url": "https://upload.escache.org/ecocoin/api/v1", "description": "Eco-coin API (Hetzner)"}
VERCEL = {"url": "https://eco-coin-verifier-trial.vercel.app", "description": "Verifier trial (Vercel)"}
HELP = {"url": "https://upload.escache.org/ecocoin/help", "description": "Help Chat (Hetzner)"}

PHOTO, VIDEO, RECITAL, RESUBMIT, HELPCHAT = "Photo check", "Video check", "Recital check", "Resubmission", "Help chat (also Cerebras)"
CEREBRAS, WORKER, NONE = "Cerebras", "Hetzner CPU worker (speech-to-text, no Cerebras)", "None (upload or bookkeeping only)"

R = "/activities/participations/my/{participationId}/submissions/{threadId}/rounds"
VSTATUS = "/verifier/{template}/{version}/events/{eventId}/submissions/{participationId}/{seqNum}"

# (router, method, path, server, tags, who checks, note)
ROUTES = [
    # ---- Eco-coin API (Hetzner)
    (api.upload, "GET", "/upload/signature", API, [PHOTO], NONE,
     "Signed one-shot URL for a submission photo (Supabase Storage)."),
    (api.upload, "POST", "/upload/video/start", API, [VIDEO, RECITAL], NONE,
     "Start a multipart R2 upload (mp4, mov, 3gp; 200 MB max). PUT each part to its URL and keep the ETag."),
    (api.upload, "POST", "/upload/video/complete", API, [VIDEO, RECITAL], NONE, "Join the parts; returns publicUrl."),
    (api.upload, "POST", "/upload/video/abort", API, [VIDEO, RECITAL], NONE, "Cancel an unfinished upload."),
    (api.activities, "POST", R, API, [PHOTO, VIDEO], CEREBRAS,
     "Stores the round and starts its checks in the background: media.video (length and frames), vision.identify "
     "(Cerebras vision, unless PlantNet is set), match.similarity and match.growth (Cerebras compares photos). "
     "Waste disposal waits for them and can approve automatically."),
    (api.activities, "PATCH", R + "/{submissionId}", API, [RESUBMIT], NONE,
     "Edit a PENDING round in place. Note: this does NOT re-run the photo/video checks; the officer sees the old findings."),
    (api.activities, "GET", "/activities/submissions/rounds/{roundId}/checks", API, [PHOTO, VIDEO], CEREBRAS,
     "Officer: the round's findings. Runs any check without a stored answer, waiting up to 8 s."),
    (api.verifier, "POST", "/verifier/{template}/{version}/submissions", API, [PHOTO, VIDEO, RECITAL, RESUBMIT], CEREBRAS,
     "LLM verdict from the master prompt for photos or video frames. A recitation option queues the recital for the "
     "Hetzner worker instead. Same body again = stored result (200); different data under a used seqNum = 409."),
    (api.verifier, "GET", VSTATUS, API, [PHOTO, VIDEO, RECITAL, RESUBMIT], CEREBRAS,
     "Status and verdict. A check still `checking` past the retry time is started again (calls Cerebras again)."),
    # ---- Vercel trial (live verifier + recital queue)
    (trial.r, "POST", "/api/upload", VERCEL, [PHOTO, VIDEO], NONE, "One photo or video frame as a JPEG data URL."),
    (trial.r, "POST", "/api/video-upload", VERCEL, [VIDEO, RECITAL], NONE,
     "Direct multipart video upload to R2 (action=start | complete | abort; mp4, mov, webm; 200 MB max)."),
    (trial.r, "POST", "/api/submit", VERCEL, [PHOTO, VIDEO, RECITAL, RESUBMIT], CEREBRAS,
     "LLM check, waiting up to 60 s for the verdict. A recitation option returns `checking` at once (no Cerebras). "
     "Same body again = stored result (200); 20 new checks per hour per user."),
    (trial.r, "GET", "/api/status", VERCEL, [PHOTO, VIDEO, RECITAL, RESUBMIT], CEREBRAS,
     "Re-read a submission; poll every minute for a recital. Re-runs a stalled LLM check."),
    (trial.w, "POST", "/api/v1/recitations/worker/claim", VERCEL, [RECITAL], WORKER,
     "Worker only (Bearer RECITATION_WORKER_SECRET): next recital, oldest first, with a 6-hour signed video link. "
     "A claim is held for 30 min."),
    (trial.w, "POST", "/api/v1/recitations/worker/{id}/result", VERCEL, [RECITAL], WORKER,
     "Worker only: per-stanza results, order, sound print and gaze. PASS at 70% or more of the 29 stanzas heard in "
     "order, FAIL under 40%, else UNCERTAIN. `retry` re-queues; UNCERTAIN after 3 tries."),
    (trial.r, "POST", "/api/help-report", VERCEL, [HELPCHAT], CEREBRAS,
     "Indirect: forwards to the Help Chat report, whose summary is written by Cerebras."),
    # ---- Help Chat (Hetzner)
    (hc.r, "POST", "/api/help/chat", HELP, [HELPCHAT], CEREBRAS,
     "Every answer except the fixed in-app replies."),
    (hc.r, "POST", "/api/help/report", HELP, [HELPCHAT], CEREBRAS, "The English and Hindi summary."),
]

TAGS = [
    {"name": PHOTO, "description": "Upload a photo, submit it, read the verdict (Cerebras)."},
    {"name": VIDEO, "description": "Upload a video in parts to R2, submit it with frames (Cerebras judges the frames)."},
    {"name": RECITAL, "description": "Paani Baawni: upload the whole recital, submit, the Hetzner worker checks it on CPU."},
    {"name": RESUBMIT, "description": "Repeat or correct a submission."},
    {"name": HELPCHAT, "description": "Not a check, but also calls Cerebras."},
]


def _find(router: APIRouter, method: str, path: str) -> APIRoute:
    for r in router.routes:
        if isinstance(r, APIRoute) and r.path == path and method in r.methods:
            return r
    raise LookupError(f"{method} {path} not found")


def build() -> FastAPI:
    app = FastAPI(title="Eco-coin check APIs", version="2026-11-13", description=__doc__, openapi_tags=TAGS)
    for router, method, path, server, tags, who, note in ROUTES:
        r = _find(router, method, path)
        app.add_api_route(
            path, r.endpoint, methods=[method], response_model=r.response_model, status_code=r.status_code,
            responses=r.responses, dependencies=r.dependencies, summary=r.summary, tags=tags,
            description=f"**Checked by:** {who}\n\n{note}",
            operation_id=f"{server['description'].split(' (')[0].lower().replace(' ', '_').replace('-', '_')}_{r.name}",
            openapi_extra={"servers": [server], "x-checked-by": who},
        )
    return app


app = build()

if __name__ == "__main__":
    spec = app.openapi()
    out = pathlib.Path(__file__).parent / "openapi" / "check-apis.json"
    out.write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    for p, ops in spec["paths"].items():
        for m, op in ops.items():
            print(f"{m.upper():6} {p}   [{', '.join(op['tags'])}]")
