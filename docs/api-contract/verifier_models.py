"""Verifier and recitation shapes, shared by the eco-coin API (/verifier) and the
Vercel trial. Source: packages/shared/src/verifier.dto.ts and recitation.dto.ts
on branch verifier-r2 (1345b6b).
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import Field, constr

from common import Json, Model, Timestamp

Id64 = constr(pattern=r"^[A-Za-z0-9_-]{1,64}$")
Verdict = Literal["PASS", "FAIL", "UNCERTAIN"]


class Label(Model):
    en: str = Field(min_length=1, max_length=80)
    hi: str = Field("", max_length=80)


class EventOption(Model):
    """One drive option. In v2, `description` is the admin's instructions for the LLM."""

    id: Id64
    label: Label
    description: str = Field(min_length=10, max_length=1000)
    check: Literal["llm", "recitation"] = Field(
        "llm", description="llm: photos/frames checked now. recitation: whole Paani Baawni video checked on Hetzner within 24 h")


class SaveEventIn(Model):
    options: list[EventOption] = Field(min_length=1, max_length=20)


class VerifierEvent(Model):
    eventId: str
    template: str = Field(examples=["tree_plantation"])
    version: str = Field(examples=["v2"])
    options: list[EventOption]
    savedAt: Timestamp
    publishedAt: Optional[Timestamp] = None
    optionsSha256: Optional[str] = None


class EventListItem(Model):
    eventId: str
    publishedAt: Optional[Timestamp] = None
    savedAt: Timestamp
    options: list[dict[str, Any]] = Field(description="[{ id, label: { en, hi } }]")


class EnvelopeMeta(Model):
    eventId: Id64
    activityVersion: Id64 = Field(description="Must match the {version} being called", examples=["v2"])
    participationId: Id64
    seqNum: int = Field(ge=1, le=999999, description="Unique per user + event + participation")
    optionId: Id64


class Location(Model):
    lat: float
    lng: float


class SubmissionData(Model):
    """`data` is free-form on the server (record<string, unknown>); these are the keys the verifier reads."""

    plantedOn: Optional[str] = Field(None, examples=["2026-10-17"])
    location: Optional[Location] = None
    notes: Optional[str] = None
    photoUrls: Optional[list[str]] = Field(None, max_length=3, description="Up to 3 photos or video frames (LLM check)")
    media: Optional[str] = Field(None, max_length=80, examples=["3 frames from a 32-second video"],
                                 description="Free text shown to the LLM; set when photoUrls are frames from a video")
    videoUrl: Optional[str] = Field(None, description="Required for a recitation option: the caller's own R2 upload, 15 min max")


class SubmissionEnvelope(Model):
    meta: EnvelopeMeta
    data: SubmissionData


class VerifierVerdict(Model):
    result: Verdict
    score: float = Field(ge=0, le=1, description="Recitation: share of the 29 stanzas heard")
    reasons: list[str] = Field(min_length=1, max_length=5)
    count: Optional[int] = Field(None, ge=0, description="v2: plants counted, or stanzas heard; null when not asked")
    findings: Optional[list[str]] = Field(None, max_length=5, description="v2: answers to the admin's other instructions")
    model: str = Field(examples=["qwen-3.8-27b", "mms-fa-int8 recitation worker (Hetzner)"])
    promptSha256: str
    optionSha256: str
    historyKeys: list[str] = Field(description="R2 keys of the past PASSED rounds shown to the LLM (max 3)")
    rawOutputSha256: str
    checkedAt: Timestamp


class VerifierStatus(Model):
    status: Literal["checking", "checked"]
    submittedAt: Timestamp
    verdict: Optional[VerifierVerdict] = None
    created: Optional[bool] = Field(None, description="Present on submit replies only")


class SubmitAccepted(Model):
    created: Literal[True] = True
    status: Literal["checking"] = "checking"


# ---------------------------------------------------------------- recitation worker


class WorkerClip(Model):
    stanza: str = Field(examples=["*"], description='"*" in full-recital mode')
    url: str = Field(description="6-hour signed R2 link")


class WorkerJob(Model):
    id: str
    tries: int
    mode: Optional[Literal["full"]] = "full"
    clips: list[WorkerClip]


class StanzaResult(Model):
    stanza: str = Field(min_length=1, examples=["s01"])
    outcome: Literal["pass", "fail", "borderline", "error"]
    score: Optional[float] = None
    decoyMax: Optional[float] = None
    seconds: Optional[float] = None
    detail: str = Field(max_length=500)


class Gaze(Model):
    facePct: Optional[float] = None
    awayPct: Optional[float] = None
    eyesClosedPct: Optional[float] = None
    medianDownDeg: Optional[float] = None
    stanzaGlancePct: Optional[float] = None
    seconds: Optional[float] = None
    noFace: Optional[bool] = None
    flag: Optional[bool] = Field(None, description="Looked away often enough that a person should watch")
    error: Optional[str] = Field(None, max_length=300)


class WorkerResultIn(Model):
    outcome: Literal["passed", "review", "failed", "retry"] = Field(
        description="retry: video unreadable; re-queued, UNCERTAIN after 3 tries")
    results: list[StanzaResult]
    error: Optional[str] = Field(None, max_length=1000)
    inOrder: Optional[bool] = None
    audioPrint: Optional[str] = Field(None, max_length=200_000, pattern=r"^[A-Za-z0-9+/]*={0,2}$",
                                      description="base64 32-bit words, one per 50 ms (duplicate-recording check)")
    gaze: Optional[Gaze] = None


class WorkerResultOut(Model):
    status: Literal["PASS", "FAIL", "UNCERTAIN", "checking"]


