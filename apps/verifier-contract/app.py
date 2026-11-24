"""Eco-coin check APIs: a simple FastAPI contract.

Photo check, video check, recital check and resubmission, as the eco-coin code
does them today (branch verifier-r2). Every route returns example data, so
"Try it out" in /docs shows the reply shape.

Run:   pip install fastapi uvicorn
       uvicorn app:app --reload        then open http://127.0.0.1:8000/docs

Replies are wrapped as {"success": true, "data": ...}. Errors are
       {"statusCode", "success": false, "message"}.

Auth:  users send `Authorization: Bearer <JWT>`; the recital worker sends
       `Authorization: Bearer <RECITATION_WORKER_SECRET>`.
"""
from typing import Generic, Literal, Optional, TypeVar

from fastapi import FastAPI, Path
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

app = FastAPI(title="Eco-coin check APIs", version="1.0", description=__doc__)

ID = r"^[A-Za-z0-9_-]{1,64}$"
NOW = "2026-11-16T10:00:00Z"


# ----------------------------------------------------------------- models

T = TypeVar("T")


class Ok(BaseModel, Generic[T]):
    success: bool = True
    data: T


class Label(BaseModel):
    en: str = Field(max_length=80, examples=["Neem drive"])
    hi: str = Field("", max_length=80, examples=["नीम अभियान"])


class EventOption(BaseModel):
    id: str = Field(pattern=ID, examples=["neem"])
    label: Label
    description: str = Field(min_length=10, max_length=1000,
                             examples=["Neem saplings in a field. Count the plants."],
                             description="Admin's instructions for the checker")
    check: Literal["llm", "recitation"] = Field(
        "llm", description="llm = photos/video frames checked by the LLM; recitation = Paani Baawni video checked on Hetzner")


class SaveEvent(BaseModel):
    options: list[EventOption] = Field(min_length=1, max_length=20)


class Event(BaseModel):
    eventId: str
    options: list[EventOption]
    savedAt: str
    publishedAt: Optional[str] = None


class PhotoUpload(BaseModel):
    uploadUrl: str = Field(description="PUT the photo bytes here")
    publicUrl: str = Field(description="Put this in photoUrls")
    path: str
    bucket: str = "submissions"


class VideoStart(BaseModel):
    ext: Literal["mp4", "mov", "3gp"] = "mp4"
    bytes: int = Field(gt=0, le=200 * 1024 * 1024, description="Max 200 MB")


class PartUrl(BaseModel):
    partNumber: int
    url: str = Field(description="PUT this slice of the file here, keep the ETag header")


class VideoPlan(BaseModel):
    provider: Literal["r2"] = "r2"
    key: str
    uploadId: str
    partSize: int = 10 * 1024 * 1024
    parts: list[PartUrl]
    publicUrl: str


class PartDone(BaseModel):
    partNumber: int
    etag: str


class VideoComplete(BaseModel):
    key: str
    uploadId: str
    parts: list[PartDone]


class VideoAbort(BaseModel):
    key: str
    uploadId: str


class VideoUrl(BaseModel):
    publicUrl: str = Field(description="Put this in videoUrl")


class Meta(BaseModel):
    eventId: str = Field(pattern=ID, examples=["neem-1"])
    activityVersion: str = Field(pattern=ID, examples=["v2"])
    participationId: str = Field(pattern=ID, examples=["part-1"])
    seqNum: int = Field(ge=1, examples=[1], description="1 for the first attempt, 2 for the next, ...")
    optionId: str = Field(pattern=ID, examples=["neem"])


class Location(BaseModel):
    lat: float = Field(examples=[23.34])
    lng: float = Field(examples=[85.31])


class Data(BaseModel):
    photoUrls: list[str] = Field([], max_length=3, description="Photo check: up to 3 photos. Video check: 3 frames from the video")
    videoUrl: Optional[str] = Field(None, description="Video check: the original video. Recital check: required")
    media: Optional[str] = Field(None, max_length=80, examples=["3 frames from a 32-second video"])
    plantedOn: Optional[str] = Field(None, examples=["2026-11-16"])
    location: Optional[Location] = None
    notes: Optional[str] = None


class Submission(BaseModel):
    meta: Meta
    data: Data


class Verdict(BaseModel):
    result: Literal["PASS", "FAIL", "UNCERTAIN"]
    score: float = Field(ge=0, le=1)
    reasons: list[str] = Field(min_length=1, max_length=5)
    count: Optional[int] = Field(None, description="Plants counted, or stanzas heard (recital)")
    findings: list[str] = []
    model: str = Field(examples=["qwen-3.8-27b"])
    checkedAt: str


class Status(BaseModel):
    status: Literal["checking", "checked"]
    submittedAt: str
    verdict: Optional[Verdict] = None


class Clip(BaseModel):
    stanza: str = Field("*", description='"*" = the whole recital')
    url: str = Field(description="6-hour signed link to the video")


class Job(BaseModel):
    id: str
    tries: int
    mode: Literal["full"] = "full"
    clips: list[Clip]


class StanzaResult(BaseModel):
    stanza: str = Field(examples=["s01"])
    outcome: Literal["pass", "fail", "borderline", "error"]
    score: Optional[float] = None


class WorkerResult(BaseModel):
    outcome: Literal["passed", "failed", "review", "retry"] = Field(description="retry = video unreadable, try again later")
    results: list[StanzaResult]
    inOrder: Optional[bool] = None
    error: Optional[str] = None


class WorkerStatus(BaseModel):
    status: Literal["PASS", "FAIL", "UNCERTAIN", "checking"] = Field(description="checking = re-queued after retry")


EXAMPLE_VERDICT = Verdict(result="PASS", score=0.9, reasons=["Four young neem plants are visible."], count=4,
                          model="qwen-3.8-27b", checkedAt=NOW)


# ----------------------------------------------------------------- routes

@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/docs")


# Events (admin sets the options and their check type)

@app.put("/api/v1/verifier/{template}/{version}/events/{eventId}", tags=["Events"], response_model=Ok[Event],
         summary="Admin: save the event's options (draft)")
def save_event(body: SaveEvent, template: str = Path(examples=["tree_plantation"]),
               version: str = Path(examples=["v2"]), eventId: str = Path(pattern=ID)):
    return Ok(data=Event(eventId=eventId, options=body.options, savedAt=NOW))


@app.post("/api/v1/verifier/{template}/{version}/events/{eventId}/publish", tags=["Events"], response_model=Ok[Event],
          summary="Admin: publish and lock the options (409 if already published)")
def publish_event(template: str, version: str, eventId: str = Path(pattern=ID)):
    return Ok(data=Event(eventId=eventId, options=[], savedAt=NOW, publishedAt=NOW))


@app.get("/api/v1/verifier/{template}/{version}/events/{eventId}/options", tags=["Events"],
         response_model=Ok[list[EventOption]], summary="The options a user can submit for")
def options(template: str, version: str, eventId: str = Path(pattern=ID)):
    return Ok(data=[EventOption(id="neem", label=Label(en="Neem drive"), description="Neem saplings. Count the plants.")])


# Uploads

@app.get("/api/v1/upload/signature", tags=["Photo check"], response_model=Ok[PhotoUpload],
         summary="Get a one-time URL to upload one photo")
def photo_upload_url(ext: Literal["jpg", "jpeg", "png", "webp", "heic"] = "jpg"):
    return Ok(data=PhotoUpload(uploadUrl="https://storage.example/upload/abc", publicUrl="https://storage.example/abc.jpg",
                               path="user-1/abc.jpg"))


@app.post("/api/v1/upload/video/start", tags=["Video check", "Recital check"], response_model=Ok[VideoPlan],
          summary="Start a video upload in 10 MB parts")
def video_start(body: VideoStart):
    n = -(-body.bytes // (10 * 1024 * 1024))
    return Ok(data=VideoPlan(key="videos/user-1/clip.mp4", uploadId="up-1", publicUrl="https://videos.escache.org/videos/user-1/clip.mp4",
                             parts=[PartUrl(partNumber=i + 1, url=f"https://r2.example/part{i + 1}") for i in range(n)]))


@app.post("/api/v1/upload/video/complete", tags=["Video check", "Recital check"], response_model=Ok[VideoUrl],
          summary="Finish the upload after all parts are PUT")
def video_complete(body: VideoComplete):
    return Ok(data=VideoUrl(publicUrl=f"https://videos.escache.org/{body.key}"))


@app.post("/api/v1/upload/video/abort", tags=["Video check", "Recital check"], response_model=Ok[dict], summary="Cancel an unfinished upload")
def video_abort(body: VideoAbort):
    return Ok(data={"aborted": True})


# Submit and check

@app.post("/api/v1/verifier/{template}/{version}/submissions", tags=["Photo check", "Video check", "Recital check", "Resubmission"],
          status_code=202, response_model=Ok[Status],
          summary="Submit for checking",
          description="202 = accepted, check runs in the background. Same body again = 200 with the stored result. "
                      "Different data under a used seqNum = 409; use the next seqNum for a new attempt.")
def submit(body: Submission, template: str, version: str):
    return Ok(data=Status(status="checking", submittedAt=NOW))


@app.get("/api/v1/verifier/{template}/{version}/events/{eventId}/submissions/{participationId}/{seqNum}",
         tags=["Photo check", "Video check", "Recital check", "Resubmission"], response_model=Ok[Status],
         summary="Get the status and verdict (poll until checked; a recital can take up to 24 h)")
def status(template: str, version: str, eventId: str, participationId: str, seqNum: int = Path(ge=1)):
    return Ok(data=Status(status="checked", submittedAt=NOW, verdict=EXAMPLE_VERDICT))


# Recital worker (Hetzner CPU, speech-to-text)

@app.post("/api/v1/recitations/worker/claim", tags=["Recital check"], response_model=Ok[Optional[Job]],
          summary="Worker: take the next recital (null when none)")
def worker_claim():
    return Ok(data=Job(id="rec-1", tries=0, clips=[Clip(url="https://videos.escache.org/signed/rec-1.mp4")]))


@app.post("/api/v1/recitations/worker/{id}/result", tags=["Recital check"], response_model=Ok[WorkerStatus],
          summary="Worker: send the result (PASS ≥70% of 29 stanzas heard in order, FAIL <40%, else UNCERTAIN)")
def worker_result(id: str, body: WorkerResult):
    return Ok(data=WorkerStatus(status="PASS"))
