"""Verifier trial on Vercel: apps/verifier-trial, branch verifier-r2 (1345b6b).

Base URL: https://eco-coin-verifier-trial.vercel.app

This is the LIVE verifier (Tannistha, 2026-10-17: the verifier stays on Vercel).
It also hosts the Paani Baawni recitation queue that the Hetzner CPU worker
pulls from, and proxies the Help Chat.

Auth:
- Users/admins: HttpOnly cookie `vt_session` (12 h) set by POST /api/login.
  Accounts come from a Vercel env (setup-trial-accounts.sh). Roles: admin, user.
- Recitation worker: `Authorization: Bearer <RECITATION_WORKER_SECRET>` (32+ chars).

Errors are `{ "message": "plain sentence" }`. Users get 20 new checks per hour
(admins exempt).
"""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, FastAPI, Query, Security
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer
from pydantic import Field, constr

from common import MessageError, Model, errors, not_implemented
from verifier_models import (
    EventListItem,
    SaveEventIn,
    SubmissionEnvelope,
    VerifierEvent,
    VerifierStatus,
    WorkerJob,
    WorkerResultIn,
    WorkerResultOut,
)

cookie = APIKeyCookie(name="vt_session", scheme_name="TrialSession", description="Set by POST /api/login", auto_error=False)
worker_bearer = HTTPBearer(scheme_name="RecitationWorkerSecret", description="RECITATION_WORKER_SECRET")


def login(_: Optional[str] = Security(cookie)) -> None: ...
def admin(_: Optional[str] = Security(cookie)) -> None: ...
def worker(_: HTTPAuthorizationCredentials = Security(worker_bearer)) -> None: ...


def E(*codes: int):
    return errors(*codes, model=MessageError)


Date = constr(pattern=r"^\d{4}-\d{2}-\d{2}$")
VersionQ = Query("v1", description="v1 or v2", examples=["v2"])

# ---------------------------------------------------------------- models


class LoginIn(Model):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class Session(Model):
    username: str
    role: Literal["admin", "user"]


class OkTrue(Model):
    ok: Literal[True] = True


class EventList(Model):
    events: list[EventListItem] = Field(description="Newest first; users see published only, admins also drafts")


class PhotoIn(Model):
    dataUrl: str = Field(pattern=r"^data:image/jpeg;base64,", description="JPEG, 1.5 MB max after decoding")


class UrlOut(Model):
    url: str


class VideoStartIn(Model):
    type: Literal["video/mp4", "video/quicktime", "video/webm"]
    bytes: int = Field(gt=0, le=200 * 1024 * 1024)


class PartUrl(Model):
    partNumber: int
    url: str = Field(description="Presigned R2 PUT, valid 1 h; keep the ETag response header")


class VideoStartOut(Model):
    key: str = Field(examples=["verifier-trial/videos/<user>/2026-11-13/<uuid>.mp4"])
    uploadId: str
    partSize: int = 10 * 1024 * 1024
    parts: list[PartUrl]


class PartDone(Model):
    partNumber: int
    etag: str = Field(min_length=1)


class VideoCompleteIn(Model):
    key: str = Field(description="Must be inside the caller's own folder (else 403)")
    uploadId: str
    parts: list[PartDone] = Field(min_length=1)


class VideoAbortIn(Model):
    key: str
    uploadId: str


class AbortedOut(Model):
    aborted: Literal[True] = True


class Health(Model):
    storage: bool
    llm: bool
    index: str = Field(description="Which index backend is configured, or none")
    login: bool
    similarity: bool
    prefix: str = Field(examples=["verifier-trial/"])
    helpReport: bool


class HelpReportIn(Model):
    from_: Date = Field(alias="from")
    to: Date


class WorkerClaimOut(Model):
    success: Literal[True] = True
    data: Optional[WorkerJob] = Field(description="null when the queue is empty; a claim is held 30 min")


class WorkerResultEnvelope(Model):
    success: Literal[True] = True
    data: WorkerResultOut


# ---------------------------------------------------------------- routes

r = APIRouter(prefix="/api")


@r.get("/login", tags=["Login"], response_model=Session, responses=E(401), summary="Who is logged in")
def whoami(): return not_implemented()


@r.post("/login", tags=["Login"], response_model=Session | OkTrue, responses=E(400, 401),
        summary="Log in (sets vt_session), or `?action=logout` (returns { ok: true })")
def login_route(body: Optional[LoginIn] = None, action: Optional[Literal["logout"]] = None): return not_implemented()


@r.get("/event", tags=["Events"], dependencies=[Depends(login)], response_model=EventList | VerifierEvent,
       responses=E(400, 401, 404),
       summary="Without `event`: list of events. With `event`: that event (draft or published)")
def get_event(version: str = VersionQ, event: Optional[constr(pattern=r"^[A-Za-z0-9_-]{1,64}$")] = None):
    return not_implemented()


@r.put("/event", tags=["Events"], dependencies=[Depends(admin)], response_model=VerifierEvent,
       responses=E(400, 401, 403, 409), summary="Admin: save the draft options (409 if published)")
def save_event(body: SaveEventIn, event: str = Query(...), version: str = VersionQ): return not_implemented()


@r.post("/event", tags=["Events"], dependencies=[Depends(admin)], response_model=VerifierEvent,
        responses=E(400, 401, 403, 404, 409), summary="Admin: publish (action=publish) and lock the options")
def publish_event(event: str = Query(...), version: str = VersionQ, action: Literal["publish"] = Query(...)):
    return not_implemented()


@r.post("/upload", tags=["Media"], dependencies=[Depends(login)], status_code=201, response_model=UrlOut,
        responses=E(400, 401, 413), summary="One photo or video frame as a JPEG data URL -> R2 url")
def upload_photo(body: PhotoIn): return not_implemented()


@r.post("/video-upload", tags=["Media"], dependencies=[Depends(login)],
        response_model=VideoStartOut | UrlOut | AbortedOut, responses=E(400, 401, 403, 413, 415, 503),
        summary="Direct multipart video upload to R2. action=start (201) -> PUT parts -> complete -> { url }; or abort")
def video_upload(action: Literal["start", "complete", "abort"],
                 body: VideoStartIn | VideoCompleteIn | VideoAbortIn):
    return not_implemented()


@r.post("/submit", tags=["Submissions"], dependencies=[Depends(login)], status_code=201, response_model=VerifierStatus,
        responses={200: {"model": VerifierStatus, "description": "Same submission sent again"}, **E(400, 401, 409, 429, 503)},
        summary="Submit and wait up to 60 s for the verdict (recitation returns status=checking at once)")
def submit(body: SubmissionEnvelope): return not_implemented()


@r.get("/status", tags=["Submissions"], dependencies=[Depends(login)], response_model=VerifierStatus,
       responses=E(400, 401, 404), summary="Re-read the caller's own submission; poll while status=checking")
def status(eventId: str, participationId: str, seqNum: int = Query(ge=1), version: str = VersionQ):
    return not_implemented()


@r.post("/help-report", tags=["Help chat"], dependencies=[Depends(admin)],
        responses=E(400, 401, 403, 502, 503),
        summary="Admin: Help Chat report for a date range (proxied to Hetzner with HELP_REPORT_SECRET). Body = help_chat.Report")
def help_report(body: HelpReportIn): return not_implemented()


@r.get("/health", tags=["Ops"], response_model=Health, summary="Public: which settings are present (never values)")
def health(): return not_implemented()


# Vercel rewrites (dist/vercel.json, written by build.mjs):
#   /api/v1/recitations/worker/claim       -> /api/recitation-worker?action=claim
#   /api/v1/recitations/worker/:id/result  -> /api/recitation-worker?action=result&id=:id
#   /api/help/chat                         -> https://upload.escache.org/ecocoin/help/api/help/chat
w = APIRouter(prefix="/api/v1/recitations/worker", tags=["Recitation worker (Hetzner -> Vercel)"],
              dependencies=[Depends(worker)])


@w.post("/claim", response_model=WorkerClaimOut, responses=E(401, 503),
        summary="Next recitation to check, oldest first (null when empty)")
def worker_claim(): return not_implemented()


@w.post("/{id}/result", response_model=WorkerResultEnvelope, responses=E(400, 401, 409, 503),
        summary="Report the worker's result; 409 if the claim expired or it was already decided")
def worker_result(id: str, body: WorkerResultIn): return not_implemented()


def build() -> FastAPI:
    app = FastAPI(
        title="Eco-coin verifier trial (Vercel)",
        version="2026-11-13",
        description=__doc__,
        servers=[{"url": "https://eco-coin-verifier-trial.vercel.app"}],
    )
    app.include_router(r)
    app.include_router(w)
    return app


app = build()
