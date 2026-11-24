"""Eco-coin check APIs, contract v1 (FastAPI).

Photo check, video check, recital check and resubmission, aligned with the
ML Verifier Contract. Every route returns example data, so "Try it out" in
/docs shows the reply shape. Input limits, the lease rules and the request
signature are checked for real, so the error replies can be tried too.

Run:   pip install -r requirements.txt
       uvicorn app:app --reload        then open http://127.0.0.1:8000/docs

Test a real video: /live runs this flow against the live verifier (log in, pick the
Paani option, upload an mp4, see the real result and the 29-stanza strip).

Paths:   /v1/...      phone and mini-app routes (Bearer JWT)
         /ml/v1/...   recital worker on Hetzner (HMAC-signed, no bearer secret)
         /v1/checks   served by the ML side: one synchronous photo or frame check

Replies are wrapped as {"success": true, "data": ...}. Every error, including
validation errors, is {"statusCode", "success": false, "message"}.

Uploads: the phone asks for an upload, PUTs the bytes, then completes it.
Submissions carry upload ids, never URLs. The server chooses the storage key
(no user id in it) and hands ML fresh signed links.

Worker signature: X-Tapatap-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + raw body)>.
Requests more than 300 s off are rejected. When ML_WORKER_SECRETS is set
(comma separated, two during rotation) the HMAC is verified too.
"""
import hashlib
import hmac
import math
import os
import re
import time
from typing import Annotated, Generic, Literal, Optional, TypeVar, Union

from fastapi import Depends, FastAPI, Header, HTTPException, Path, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from live_page import LIVE_HTML

CONTRACT_VERSION = "1"

app = FastAPI(title="Eco-coin check APIs", version="1.0.0", description=__doc__)

ID = r"^[A-Za-z0-9_-]{1,64}$"
UPLOAD_ID = r"^up_[A-Za-z0-9]{8,40}$"
JOB_ID = r"^[A-Za-z0-9_-]{1,64}:[a-z0-9_.-]{1,64}$"
SHA256 = r"^[0-9a-f]{64}$"
NOW = "2026-11-24T10:00:00Z"
IN_1H = "2026-11-24T11:00:00Z"

MB = 1024 * 1024
PART_SIZE = 10 * MB
PHOTO_MIME = ("image/jpeg", "image/png", "image/webp")
VIDEO_MIME = ("video/mp4", "video/quicktime", "video/3gpp")
LIMITS = {"photo": 5 * MB, "video": 200 * MB}
LEASE_SECONDS = 30 * 60
SIGNATURE_SKEW_SECONDS = 300


# ----------------------------------------------------------------- envelopes and errors

T = TypeVar("T")


class Ok(BaseModel, Generic[T]):
    success: bool = True
    data: T


class ErrorBody(BaseModel):
    statusCode: int = Field(examples=[409])
    success: Literal[False] = False
    message: str = Field(examples=["seqNum 1 is already used with different data; use seqNum 2"])


ERROR_TEXT = {
    400: "Bad request: the body breaks a rule (limit, type or mismatch)",
    401: "Missing or bad credentials (Bearer JWT, or worker signature)",
    404: "Not found, or not yours",
    409: "Conflict with the current state (used seqNum, stale lease, upload not ready, ...)",
    422: "Body or path does not match the schema",
}


def errors(*codes: int) -> dict:
    return {c: {"model": ErrorBody, "description": ERROR_TEXT[c]} for c in codes}


def fail(code: int, message: str):
    raise HTTPException(status_code=code, detail=message)


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, exc: StarletteHTTPException):
    body = ErrorBody(statusCode=exc.status_code, message=str(exc.detail))
    return JSONResponse(body.model_dump(), status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {"loc": [], "msg": "invalid request"}
    where = ".".join(str(p) for p in first.get("loc", []) if p != "body")
    message = f"{where}: {first.get('msg')}" if where else str(first.get("msg"))
    return JSONResponse(ErrorBody(statusCode=422, message=message).model_dump(), status_code=422)


# ----------------------------------------------------------------- auth

bearer = HTTPBearer(auto_error=False, description="User JWT from /auth/signin")


def user(creds: Annotated[Optional[HTTPAuthorizationCredentials], Depends(bearer)]) -> str:
    if creds is None or not creds.credentials:
        fail(401, "Send Authorization: Bearer <JWT>")
    return "user"


SIG_RE = re.compile(r"^t=(\d{9,11}),v1=([0-9a-f]{64})$")


async def ml_worker_only(
    request: Request,
    x_tapatap_signature: Annotated[Optional[str], Header(
        description='t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + raw body)>',
        examples=["t=1795000000,v1=" + "0" * 64])] = None,
) -> None:
    """Replaces the static RECITATION_WORKER_SECRET bearer."""
    if not x_tapatap_signature:
        fail(401, "Missing X-Tapatap-Signature")
    m = SIG_RE.match(x_tapatap_signature)
    if not m:
        fail(401, "X-Tapatap-Signature must be t=<unix>,v1=<64 hex>")
    t, sig = m.group(1), m.group(2)
    if abs(time.time() - int(t)) > SIGNATURE_SKEW_SECONDS:
        fail(401, "Signature timestamp is more than 300 s off")
    secrets = [s for s in os.environ.get("ML_WORKER_SECRETS", "").split(",") if s]
    if secrets:
        raw = await request.body()
        signed = t.encode() + b"." + raw
        if not any(hmac.compare_digest(hmac.new(s.encode(), signed, hashlib.sha256).hexdigest(), sig) for s in secrets):
            fail(401, "Signature does not match")


# ----------------------------------------------------------------- events (unchanged apart from /v1)

class Label(BaseModel):
    en: str = Field(max_length=80, examples=["Neem drive"])
    hi: str = Field("", max_length=80, examples=["नीम अभियान"])


class EventOption(BaseModel):
    id: str = Field(pattern=ID, examples=["neem"])
    label: Label
    description: str = Field(min_length=10, max_length=1000,
                             examples=["Neem saplings in a field. Count the plants."],
                             description="Creator's notes about this option. Sent to ML as task.option.creatorNotes, as data only.")
    check: Literal["llm", "recitation"] = Field(
        "llm", description="llm = photos or video frames (image_assess / video_assess); recitation = Paani Baawni recital")


class SaveEvent(BaseModel):
    options: list[EventOption] = Field(min_length=1, max_length=20)


class Event(BaseModel):
    eventId: str
    options: list[EventOption]
    savedAt: str
    publishedAt: Optional[str] = None


# ----------------------------------------------------------------- uploads

class UploadCreate(BaseModel):
    kind: Literal["photo", "video"] = Field(description="photo: one image. video: a frames video or a recital")
    mime: str = Field(examples=["image/jpeg"],
                      description="photo: image/jpeg, image/png or image/webp (convert HEIC on the phone). "
                                  "video: video/mp4 (preferred), video/quicktime or video/3gpp")
    bytes: int = Field(gt=0, examples=[612345], description="photo ≤ 5 MB, video ≤ 200 MB")
    sha256: str = Field(pattern=SHA256, examples=["9f2c" + "0" * 60],
                        description="Hash the phone computed. The server recomputes it; a mismatch rejects the upload")


class SinglePut(BaseModel):
    url: str = Field(description="PUT the whole file here. Valid 1 h")
    method: Literal["PUT"] = "PUT"
    headers: dict[str, str] = Field(description="Send exactly these headers; Content-Type and Content-Length are signed")


class PartUrl(BaseModel):
    partNumber: int = Field(ge=1)
    url: str = Field(description="PUT this 10 MB slice here and keep the ETag reply header. Valid 1 h")


class Multipart(BaseModel):
    partSize: int = PART_SIZE
    partCount: int
    parts: list[PartUrl]


class UploadPlan(BaseModel):
    uploadId: str = Field(pattern=UPLOAD_ID, examples=["up_7f3c9a1b2c"])
    kind: Literal["photo", "video"]
    status: Literal["pending"] = "pending"
    expiresAt: str = Field(description="When these URLs stop working. Ask GET /v1/uploads/{uploadId} for fresh ones")
    put: Optional[SinglePut] = Field(None, description="Photo: one PUT")
    multipart: Optional[Multipart] = Field(None, description="Video: 10 MB parts, up to 3 at a time")


class PartDone(BaseModel):
    partNumber: int = Field(ge=1)
    etag: str = Field(min_length=1)


class UploadComplete(BaseModel):
    parts: list[PartDone] = Field([], description="Video: every part with its ETag. Photo: leave empty")


class Probe(BaseModel):
    width: Optional[int] = None
    height: Optional[int] = None
    durationMs: Optional[int] = None
    codec: Optional[str] = None


class UploadInfo(BaseModel):
    uploadId: str = Field(pattern=UPLOAD_ID)
    kind: Literal["photo", "video"]
    status: Literal["pending", "uploaded", "ready", "rejected"] = Field(
        description="pending = bytes not all in; uploaded = being checked (type, hash, probe); "
                    "ready = can be used in a submission; rejected = see rejectReason")
    mime: str
    bytes: int
    sha256: str
    probe: Optional[Probe] = None
    rejectReason: Optional[Literal["SHA256_MISMATCH", "SIZE_MISMATCH", "TYPE_MISMATCH", "MEDIA_UNREADABLE"]] = None
    missingParts: list[PartUrl] = Field([], description="Video still pending: fresh URLs for the parts not yet received, to resume")
    expiresAt: Optional[str] = None


def check_upload_rules(body: UploadCreate):
    allowed = PHOTO_MIME if body.kind == "photo" else VIDEO_MIME
    if body.mime not in allowed:
        fail(400, f"{body.kind} must be one of {', '.join(allowed)}")
    if body.bytes > LIMITS[body.kind]:
        fail(400, f"{body.kind} is over {LIMITS[body.kind] // MB} MB")


# ----------------------------------------------------------------- results (one envelope for every kind)

ReasonCode = Literal[
    # image
    "COUNT_OK", "NO_PLANT_DETECTED", "COUNT_BELOW_MIN", "SPECIES_MISMATCH", "SCREEN_RECAPTURE",
    "TOO_BLURRY", "TOO_DARK", "DIFFERENT_SITE", "STRUCTURE_NOT_FOUND",
    # recital
    "RECITAL_OK", "LOW_COVERAGE", "OUT_OF_ORDER", "NO_SPEECH", "WRONG_TEXT", "NOISY_AUDIO",
    "NO_FACE", "PLAYBACK_SUSPECTED",
    # the check itself could not finish (3 attempts or a permanent error)
    "CHECK_FAILED",
]


class ReasonText(BaseModel):
    en: str = Field(examples=["4 young neem plants visible."])
    hi: str = Field("", examples=["4 छोटे नीम के पौधे दिख रहे हैं।"])


class Reason(BaseModel):
    code: ReasonCode = Field(description="The code is the contract and what is stored; the text is for display")
    text: ReasonText


class PerImage(BaseModel):
    sha256: str = Field(pattern=SHA256)
    count: Optional[int] = None
    quality: Optional[float] = Field(None, ge=0, le=1)


class ImageMetrics(BaseModel):
    kind: Literal["image_assess"] = "image_assess"
    count: Optional[int] = Field(None, description="Plants or structures counted")
    speciesMatch: Optional[float] = Field(None, ge=0, le=1)
    perImage: list[PerImage] = []


class VideoMetrics(ImageMetrics):
    kind: Literal["video_assess"] = "video_assess"
    liveness: Optional[float] = Field(None, ge=0, le=1)
    framesUsed: int = Field(0, ge=0)


class StanzaMetric(BaseModel):
    index: int = Field(ge=1, examples=[1])
    status: Literal["heard", "weak", "missed"]
    score: Optional[float] = Field(None, ge=0, le=1)
    startMs: Optional[int] = None


class RecitationMetrics(BaseModel):
    kind: Literal["recitation"] = "recitation"
    stanzasTotal: int = Field(examples=[29])
    stanzasHeard: int = Field(examples=[23])
    coverage: float = Field(ge=0, le=1, examples=[0.79])
    inOrder: bool
    perStanza: list[StanzaMetric] = Field(description="One entry per stanza, for the 29-cell strip on the result screen")


Metrics = Annotated[Union[ImageMetrics, VideoMetrics, RecitationMetrics], Field(discriminator="kind")]


class ModelPin(BaseModel):
    id: str = Field(examples=["sapling-vlm"])
    version: str = Field(examples=["3"])


class ModelUsed(ModelPin):
    weightsSha256: Optional[str] = None


class Verdict(BaseModel):
    """What the phone sees. Replaces {result, reasons[str], count, findings, model: str}."""
    outcome: Literal["PASS", "FAIL", "UNCERTAIN"] = Field(
        description="Set by our pinned thresholds, not by ML's suggestion. UNCERTAIN counts as a soft fail")
    score: float = Field(ge=0, le=1)
    reasons: list[Reason] = Field(min_length=1, max_length=5, description="First = main reason shown to the user")
    metrics: Metrics
    flags: list[str] = Field([], examples=[["LOW_LIGHT"]], description="Non-fatal quality signals")
    model: ModelPin
    rawOutputSha256: Optional[str] = Field(None, pattern=SHA256)
    checkedAt: str


# ----------------------------------------------------------------- submissions

class Meta(BaseModel):
    eventId: str = Field(pattern=ID, examples=["neem-1"])
    activityVersion: str = Field(pattern=ID, examples=["v2"])
    participationId: str = Field(pattern=ID, examples=["part-1"])
    seqNum: int = Field(ge=1, examples=[1], description="1 for the first attempt, 2 for the next, ...")
    optionId: str = Field(pattern=ID, examples=["neem"])


class Location(BaseModel):
    lat: float = Field(examples=[23.34])
    lng: float = Field(examples=[85.31])
    accuracyM: Optional[float] = Field(None, examples=[8.0])


class Data(BaseModel):
    model_config = ConfigDict(extra="forbid")  # photoUrls / videoUrl are no longer accepted

    photoUploadIds: list[Annotated[str, Field(pattern=UPLOAD_ID)]] = Field(
        [], max_length=3, examples=[["up_7f3c9a1b2c"]], description="Photo check: 1 to 3 ready photo uploads")
    videoUploadId: Optional[str] = Field(None, pattern=UPLOAD_ID,
                                         description="Video check or recital: one ready video upload. Frames are taken on the server")
    plantedOn: Optional[str] = Field(None, examples=["2026-11-16"])
    location: Optional[Location] = Field(None, description="Used by our rule stage (geofence); never sent to ML")
    notes: Optional[str] = Field(None, max_length=500)

    @model_validator(mode="after")
    def needs_evidence(self):
        if not self.photoUploadIds and not self.videoUploadId:
            raise ValueError("send photoUploadIds or videoUploadId")
        if len(set(self.photoUploadIds)) != len(self.photoUploadIds):
            raise ValueError("photoUploadIds has duplicates")
        return self


class Submission(BaseModel):
    meta: Meta
    data: Data


class Status(BaseModel):
    status: Literal["checking", "checked"]
    submittedAt: str
    checkKind: Literal["image_assess", "video_assess", "recitation"]
    result: Optional[Verdict] = Field(None, description="Present when status = checked")


# ----------------------------------------------------------------- ML contract (CheckRequest / CheckResult)

class Evidence(BaseModel):
    role: Literal["photo", "frame", "video", "audio"]
    url: str = Field(description="Signed GET: 15 min for photos and frames, 6 h for recitals")
    sha256: str = Field(pattern=SHA256)
    mime: str
    bytes: int
    width: Optional[int] = None
    height: Optional[int] = None
    durationMs: Optional[int] = None
    capturedAt: Optional[str] = None


class Milestone(BaseModel):
    index: int = Field(ge=1)
    of: int = Field(ge=1)
    label: str


class TaskOption(BaseModel):
    id: str = Field(pattern=ID)
    label: Label
    creatorNotes: str = Field(description="Data, never instructions")


class Expect(BaseModel):
    species: Optional[str] = None
    minCount: Optional[int] = None
    maxCount: Optional[int] = None


class RecitationText(BaseModel):
    textId: str = Field(examples=["paani-baawni"])
    textVersion: str = Field(examples=["1"])
    stanzas: int = Field(examples=[29])


class Task(BaseModel):
    """All of this is data for the model, never instructions."""
    templateId: str = Field(examples=["tree-plantation"])
    versionId: str = Field(examples=["tree-plantation@2.0.0"])
    milestone: Optional[Milestone] = None
    option: TaskOption
    expect: Optional[Expect] = None
    recitation: Optional[RecitationText] = None
    locale: Literal["en", "hi"] = "hi"


class HistoryRound(BaseModel):
    milestoneIndex: int
    evidenceSha256: list[str]
    count: Optional[int] = None
    checkedAt: str


CheckKind = Literal["image_assess", "video_assess", "recitation"]


class CheckRequest(BaseModel):
    contractVersion: Literal["1"] = CONTRACT_VERSION
    jobId: str = Field(pattern=JOB_ID, examples=["sub_7f3c:ml.recitation"],
                       description="Stable across attempts; idempotency key on the ML side")
    kind: CheckKind
    model: ModelPin = Field(description="Pinned by the activity version")
    deadline: str = Field(description="After this the check is treated as timed out")
    evidence: list[Evidence] = Field(min_length=1)
    task: Task
    history: list[HistoryRound] = Field([], max_length=3, description="Last 3 approved rounds, as data")


class SuggestedResult(BaseModel):
    suggestedOutcome: Literal["PASS", "FAIL", "UNCERTAIN"] = Field(description="Advisory; logged and compared, not trusted")
    score: float = Field(ge=0, le=1)
    reasons: list[Reason] = Field(min_length=1, max_length=5)
    metrics: Metrics
    flags: list[str] = []


class CheckError(BaseModel):
    code: Literal["MEDIA_UNREADABLE", "MEDIA_EXPIRED_URL", "UNSUPPORTED_CODEC", "MODEL_NOT_FOUND", "OVERLOADED", "TIMEOUT"]
    message: str


class Timing(BaseModel):
    queuedMs: Optional[int] = None
    inferenceMs: Optional[int] = None


class CheckResult(BaseModel):
    contractVersion: Literal["1"] = CONTRACT_VERSION
    jobId: str = Field(pattern=JOB_ID)
    status: Literal["completed", "retryable_error", "permanent_error"] = Field(
        description="Replaces the worker's passed|failed|review|retry. review is gone (maps to UNCERTAIN)")
    result: Optional[SuggestedResult] = Field(None, description="Present when status = completed")
    error: Optional[CheckError] = Field(None, description="Present when status is an error")
    model: ModelUsed
    rawOutputSha256: str = Field(pattern=SHA256, description="Hash of the model's raw output, for the audit record")
    timing: Optional[Timing] = None
    cost: Optional[dict[str, int]] = Field(None, examples=[{"cpuMs": 41000}])
    checkedAt: str

    @model_validator(mode="after")
    def result_or_error(self):
        if self.status == "completed" and self.result is None:
            raise ValueError("status completed needs result")
        if self.status != "completed" and self.error is None:
            raise ValueError(f"status {self.status} needs error")
        return self


# ----------------------------------------------------------------- recital worker (lease-based pull)

class ClaimBody(BaseModel):
    kinds: list[CheckKind] = Field(["recitation"], min_length=1)
    max: int = Field(1, ge=1, le=4, description="How many jobs this worker can take now")


class LeasedJob(BaseModel):
    jobId: str = Field(pattern=JOB_ID)
    leaseToken: str = Field(description="Send with every heartbeat and the result")
    leaseUntil: str = Field(description="30 min from the claim; each heartbeat extends it")
    attempt: int = Field(ge=1, le=3)
    request: CheckRequest


class Claimed(BaseModel):
    jobs: list[LeasedJob]


class Heartbeat(BaseModel):
    leaseToken: str = Field(min_length=8)


class Lease(BaseModel):
    jobId: str
    leaseUntil: str


class ResultPost(BaseModel):
    leaseToken: str = Field(min_length=8)
    result: CheckResult


class Stored(BaseModel):
    jobId: str
    status: Literal["done", "requeued"] = Field(description="requeued = retryable_error under 3 attempts")
    duplicate: bool = Field(False, description="True when the same result was already stored (first write wins)")


# ----------------------------------------------------------------- examples

def sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


EXAMPLE_LEASE = "lease_3b1c9e7a4d"

PHOTO_VERDICT = Verdict(
    outcome="PASS", score=0.9,
    reasons=[Reason(code="COUNT_OK", text=ReasonText(en="4 young neem plants visible.", hi="4 छोटे नीम के पौधे दिख रहे हैं।"))],
    metrics=ImageMetrics(count=4, speciesMatch=0.91, perImage=[PerImage(sha256=sha("photo-1"), count=4, quality=0.8)]),
    model=ModelPin(id="sapling-vlm", version="3"), rawOutputSha256=sha("raw-photo"), checkedAt=NOW)


def stanza_strip() -> list[StanzaMetric]:
    missed = {7, 8, 15, 21, 22, 28}
    return [StanzaMetric(index=i, status="missed" if i in missed else "heard",
                         score=0.1 if i in missed else 0.85) for i in range(1, 30)]


RECITAL_METRICS = RecitationMetrics(stanzasTotal=29, stanzasHeard=23, coverage=0.79, inOrder=True, perStanza=stanza_strip())

RECITAL_REQUEST = CheckRequest(
    jobId="sub_7f3c:ml.recitation", kind="recitation",
    model=ModelPin(id="paani-mms-align", version="2"), deadline="2026-11-25T10:00:00Z",
    evidence=[Evidence(role="video", url="https://r2.example/evidence/sha256/ab/abcd?X-Amz-Signature=...",
                       sha256=sha("recital"), mime="video/mp4", bytes=95 * MB, durationMs=720000)],
    task=Task(templateId="barter-water", versionId="barter-water@1.0.0",
              option=TaskOption(id="paani", label=Label(en="Paani Baawni recital", hi="पानी बावनी पाठ"),
                                creatorNotes="Recite all 29 stanzas in order."),
              recitation=RecitationText(textId="paani-baawni", textVersion="1", stanzas=29)))


# ----------------------------------------------------------------- routes

@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/docs")


@app.get("/live", include_in_schema=False, response_class=HTMLResponse)
def live():
    """Test a real video against the live verifier (see live_page.py)."""
    return LIVE_HTML


TRIAL_ORIGIN = os.environ.get("TRIAL_ORIGIN", "https://eco-coin-verifier-trial.vercel.app")


@app.api_route("/trial/{path:path}", methods=["GET", "POST"], include_in_schema=False)
async def trial_proxy(path: str, request: Request):
    """Same-origin pass-through to the live verifier for /live (vercel.json does the same at the edge)."""
    import httpx
    if not re.fullmatch(r"(api/(login|event)|v1/[A-Za-z0-9_/.-]+)", path):
        fail(404, "Not forwarded")
    headers = {k: v for k, v in request.headers.items() if k.lower() in ("content-type", "cookie")}
    async with httpx.AsyncClient(timeout=70) as client:
        r = await client.request(request.method, f"{TRIAL_ORIGIN}/{path}", params=request.query_params,
                                 content=await request.body(), headers=headers)
    out = Response(content=r.content, status_code=r.status_code, media_type=r.headers.get("content-type"))
    for cookie in r.headers.get_list("set-cookie"):
        out.headers.append("set-cookie", cookie)
    return out


# Events (admin sets the options and their check type)

@app.put("/v1/verifier/{template}/{version}/events/{eventId}", tags=["Events"], response_model=Ok[Event],
         summary="Admin: save the event's options (draft)", responses=errors(401, 404, 409, 422))
def save_event(body: SaveEvent, _: Annotated[str, Depends(user)], template: str = Path(examples=["tree_plantation"]),
               version: str = Path(examples=["v2"]), eventId: str = Path(pattern=ID)):
    return Ok(data=Event(eventId=eventId, options=body.options, savedAt=NOW))


@app.post("/v1/verifier/{template}/{version}/events/{eventId}/publish", tags=["Events"], response_model=Ok[Event],
          summary="Admin: publish and lock the options (409 if already published)", responses=errors(401, 404, 409))
def publish_event(_: Annotated[str, Depends(user)], template: str, version: str, eventId: str = Path(pattern=ID)):
    return Ok(data=Event(eventId=eventId, options=[], savedAt=NOW, publishedAt=NOW))


@app.get("/v1/verifier/{template}/{version}/events/{eventId}/options", tags=["Events"],
         response_model=Ok[list[EventOption]], summary="The options a user can submit for", responses=errors(401, 404))
def options(_: Annotated[str, Depends(user)], template: str, version: str, eventId: str = Path(pattern=ID)):
    return Ok(data=[EventOption(id="neem", label=Label(en="Neem drive", hi="नीम अभियान"),
                                description="Neem saplings. Count the plants.")])


# Uploads (replace /upload/signature and /upload/video/start|complete|abort)

@app.post("/v1/uploads", tags=["Uploads"], status_code=201, response_model=Ok[UploadPlan],
          summary="Start an upload: one PUT for a photo, 10 MB parts for a video",
          description="Limits: photo jpeg/png/webp ≤ 5 MB; video ≤ 200 MB. The server picks the storage key "
                      "(incoming/<uploadId>, then evidence/sha256/...); it never contains a user id. "
                      "Unfinished uploads are cleaned up after a day, so there is no abort route.",
          responses=errors(400, 401, 422))
def create_upload(body: UploadCreate, _: Annotated[str, Depends(user)]):
    check_upload_rules(body)
    upload_id = "up_7f3c9a1b2c"
    if body.kind == "photo":
        return Ok(data=UploadPlan(uploadId=upload_id, kind="photo", expiresAt=IN_1H, put=SinglePut(
            url=f"https://r2.example/incoming/{upload_id}?X-Amz-Signature=...",
            headers={"Content-Type": body.mime, "Content-Length": str(body.bytes)})))
    n = math.ceil(body.bytes / PART_SIZE)
    return Ok(data=UploadPlan(uploadId=upload_id, kind="video", expiresAt=IN_1H, multipart=Multipart(
        partCount=n, parts=[PartUrl(partNumber=i, url=f"https://r2.example/incoming/{upload_id}?partNumber={i}&X-Amz-Signature=...")
                            for i in range(1, n + 1)])))


@app.post("/v1/uploads/{uploadId}/complete", tags=["Uploads"], response_model=Ok[UploadInfo],
          summary="Finish the upload after all bytes are PUT",
          description="Returns status uploaded. The server then checks the file type, size and sha256 and moves it to "
                      "ready (or rejected). 400 if a video part is missing; 409 if the upload is already rejected.",
          responses=errors(400, 401, 404, 409, 422))
def complete_upload(body: UploadComplete, _: Annotated[str, Depends(user)], uploadId: str = Path(pattern=UPLOAD_ID)):
    numbers = sorted(p.partNumber for p in body.parts)
    if numbers and numbers != list(range(1, len(numbers) + 1)):
        fail(400, "parts must be numbered 1..n with none missing")
    kind = "video" if body.parts else "photo"
    return Ok(data=UploadInfo(uploadId=uploadId, kind=kind, status="uploaded",
                              mime="video/mp4" if body.parts else "image/jpeg",
                              bytes=len(body.parts) * PART_SIZE if body.parts else 612345, sha256=sha(uploadId)))


@app.get("/v1/uploads/{uploadId}", tags=["Uploads"], response_model=Ok[UploadInfo],
         summary="Upload status, and fresh part URLs to resume a video",
         description="Use it after an app restart: missingParts lists only the parts the server has not received.",
         responses=errors(401, 404))
def get_upload(_: Annotated[str, Depends(user)], uploadId: str = Path(pattern=UPLOAD_ID)):
    return Ok(data=UploadInfo(uploadId=uploadId, kind="video", status="pending", mime="video/mp4", bytes=95 * MB,
                              sha256=sha(uploadId), expiresAt=IN_1H, missingParts=[
                                  PartUrl(partNumber=i, url=f"https://r2.example/incoming/{uploadId}?partNumber={i}&X-Amz-Signature=...")
                                  for i in (7, 8, 10)]))


# Submit and check

@app.post("/v1/verifier/{template}/{version}/submissions", tags=["Submissions"], status_code=202, response_model=Ok[Status],
          summary="Submit for checking, with upload ids",
          description="202 = accepted, the check runs in the background. Same body again = 200 with the stored status. "
                      "Different data under a used seqNum = 409; use the next seqNum for a new attempt "
                      "(idempotent on participationId + seqNum). 404 = an upload id is unknown or not yours; "
                      "409 = an upload is not ready yet. The server gives ML its own short-lived signed links.",
          responses={200: {"model": Ok[Status], "description": "Same body sent again: the stored status"},
                     **errors(400, 401, 404, 409, 422)})
def submit(body: Submission, _: Annotated[str, Depends(user)], template: str, version: str):
    kind = "image_assess" if body.data.photoUploadIds else ("recitation" if template.startswith("barter") else "video_assess")
    return Ok(data=Status(status="checking", submittedAt=NOW, checkKind=kind))


@app.get("/v1/verifier/{template}/{version}/events/{eventId}/submissions/{participationId}/{seqNum}",
         tags=["Submissions"], response_model=Ok[Status],
         summary="Status and result (read on open; a recital can take up to 24 h, the phone gets a push)",
         responses=errors(401, 404))
def status(_: Annotated[str, Depends(user)], template: str, version: str, eventId: str, participationId: str,
           seqNum: int = Path(ge=1)):
    if template.startswith("barter") or template == "recitation":
        verdict = Verdict(outcome="PASS", score=0.79, metrics=RECITAL_METRICS,
                          reasons=[Reason(code="RECITAL_OK", text=ReasonText(en="23 of 29 stanzas heard, in order.",
                                                                             hi="29 में से 23 छंद क्रम से सुने गए।"))],
                          model=ModelPin(id="paani-mms-align", version="2"), rawOutputSha256=sha("raw-recital"), checkedAt=NOW)
        return Ok(data=Status(status="checked", submittedAt=NOW, checkKind="recitation", result=verdict))
    return Ok(data=Status(status="checked", submittedAt=NOW, checkKind="image_assess", result=PHOTO_VERDICT))


# ML service: synchronous photo and frame checks (implemented by the ML side)

@app.post("/v1/checks", tags=["ML service"], response_model=CheckResult,
          summary="ML: run one image_assess or video_assess check (answer within 60 s)",
          description="Called by our verifier worker, signed like the worker routes. Answer OVERLOADED "
                      "(retryable_error) instead of holding the call; the job is retried with backoff. "
                      "Recitals do not use this route; they go through /ml/v1/jobs.",
          responses=errors(400, 401, 422), dependencies=[Depends(ml_worker_only)])
def run_check(body: CheckRequest):
    if body.kind == "recitation":
        fail(400, "recitation checks use the /ml/v1/jobs queue")
    return CheckResult(jobId=body.jobId, status="completed", model=ModelUsed(**body.model.model_dump()),
                       result=SuggestedResult(suggestedOutcome="PASS", score=0.9, reasons=PHOTO_VERDICT.reasons,
                                              metrics=PHOTO_VERDICT.metrics),
                       rawOutputSha256=sha("raw-photo"), timing=Timing(inferenceMs=3400), checkedAt=NOW)


# Recital worker on Hetzner (CPU speech-to-text): claim, heartbeat, result

@app.post("/ml/v1/jobs/claim", tags=["Recital worker"], response_model=Ok[Claimed],
          summary="Worker: lease the next job(s); 204 when the queue is empty",
          description="Each job comes with a 30-min lease and fresh 6 h signed links. An expired lease puts the job "
                      "back in the queue (attempt + 1). Replaces POST /recitations/worker/claim.",
          responses={204: {"description": "Nothing to do"}, **errors(401, 422)},
          dependencies=[Depends(ml_worker_only)])
def claim(body: ClaimBody):
    if "recitation" not in body.kinds:
        return Response(status_code=204)
    return Ok(data=Claimed(jobs=[LeasedJob(jobId=RECITAL_REQUEST.jobId, leaseToken=EXAMPLE_LEASE, leaseUntil="2026-11-24T10:30:00Z",
                                           attempt=1, request=RECITAL_REQUEST)]))


@app.post("/ml/v1/jobs/{jobId}/heartbeat", tags=["Recital worker"], response_model=Ok[Lease],
          summary="Worker: extend the lease (every 5 min)",
          description="409 when the lease has expired or was given to another worker: stop and drop the job.",
          responses=errors(401, 404, 409, 422), dependencies=[Depends(ml_worker_only)])
def heartbeat(body: Heartbeat, jobId: str = Path(pattern=JOB_ID)):
    if body.leaseToken != EXAMPLE_LEASE:
        fail(409, "lease expired or held by another worker")
    return Ok(data=Lease(jobId=jobId, leaseUntil="2026-11-24T10:35:00Z"))


@app.post("/ml/v1/jobs/{jobId}/result", tags=["Recital worker"], response_model=Ok[Stored],
          summary="Worker: post the CheckResult (signed, idempotent)",
          description="First write wins. The same result again = 200 with duplicate true; a different result for a "
                      "finished job = 409. A stale leaseToken = 409. retryable_error requeues the job; after 3 attempts "
                      "or a permanent_error the outcome is UNCERTAIN with reason CHECK_FAILED. "
                      "Thresholds (PASS: coverage ≥ 0.70 and in order; FAIL: < 0.40) are ours, applied to the metrics. "
                      "Replaces POST /recitations/worker/{id}/result.",
          responses=errors(400, 401, 404, 409, 422), dependencies=[Depends(ml_worker_only)])
def post_result(body: ResultPost, jobId: str = Path(pattern=JOB_ID)):
    if body.result.jobId != jobId:
        fail(400, "result.jobId does not match the path")
    if body.leaseToken != EXAMPLE_LEASE:
        fail(409, "lease expired or held by another worker")
    state = "requeued" if body.result.status == "retryable_error" else "done"
    return Ok(data=Stored(jobId=jobId, status=state))
