"""Eco-coin API: the Express service in apps/api, deployed on Hetzner.

Public base URL: https://upload.escache.org/ecocoin/api/v1   (pm2 `ecocoin-api`)

Read from branch `master` (0991884) for auth, users, wallets, activities, votes
and upload, and from branch `verifier-r2` (1345b6b) for /verifier, which only
exists on that branch.

Auth: `Authorization: Bearer <JWT>` from POST /auth/signin (7-day expiry,
payload `{ userId }`). "admin" routes additionally need a user_profiles row
with role ADMIN (else 403 "Admin privileges required").
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, FastAPI, Path, Query, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import EmailStr, Field, constr, model_validator

from common import (
    ApiResponse,
    Json,
    Model,
    Ok,
    OkPage,
    Page,
    Timestamp,
    errors,
    not_implemented,
)

bearer = HTTPBearer(scheme_name="JWT", description="JWT from POST /auth/signin")


def login(_: HTTPAuthorizationCredentials = Security(bearer)) -> None:
    """requireAuth: any signed-in user."""


def admin(_: HTTPAuthorizationCredentials = Security(bearer)) -> None:
    """requireAdmin: signed in AND has an ADMIN profile."""


AUTH = [Depends(login)]
ADMIN = [Depends(admin)]

Phone10 = constr(min_length=10, max_length=10)
Otp6 = constr(min_length=6, max_length=6)
Id64 = constr(pattern=r"^[A-Za-z0-9_-]{1,64}$")

# ==========================================================================
# Auth  (/auth)  packages/shared/src/auth.dto.ts
# ==========================================================================

UserStatus = Literal["ACTIVE", "CLOSED", "BANNED"]


class AuthUser(Model):
    id: str
    name: str
    phone: str
    email: Optional[str] = None
    status: UserStatus
    createdAt: Optional[Timestamp] = None
    updatedAt: Optional[Timestamp] = None


class SignupIn(Model):
    name: str = Field(min_length=2)
    phone: Phone10
    email: Optional[EmailStr | Literal[""]] = None
    password: str = Field(min_length=6)


class SignupOut(Model):
    phone: str
    message: str = Field(examples=["OTP sent to phone"])


class VerifyOtpIn(Model):
    phone: str = Field(min_length=10)
    phoneOtp: Otp6
    emailOtp: Optional[Otp6 | Literal[""]] = Field(None, description="Required when signup had an email")


class LoginOtpIn(Model):
    phone: str


class MessageOut(Model):
    message: str


class SigninIn(Model):
    phone: Phone10
    password: Optional[str] = None
    otp: Optional[Otp6 | Literal[""]] = None

    @model_validator(mode="after")
    def one_of(self):
        if not (self.password or self.otp):
            raise ValueError("Either password or OTP must be provided")
        return self


class SigninOut(Model):
    token: str
    user: AuthUser


class ForgotPasswordIn(Model):
    phone: str = Field(min_length=10)


class ForgotPasswordOut(Model):
    identifier: str = Field(description="The phone number; pass it back as `identifier`")


class ResetPasswordIn(Model):
    identifier: str = Field(description="Phone number")
    token: str = Field(description="6-digit code sent by SMS")
    newPassword: str = Field(min_length=6)


class RefreshIn(Model):
    token: str = Field(description="The current (not yet expired) JWT")


class TokenOut(Model):
    token: str


auth = APIRouter(prefix="/auth", tags=["Auth"])


@auth.post("/signup", response_model=ApiResponse[SignupOut], responses=errors(400, 409),
           summary="Start signup: sends OTP to phone (and email if given)")
def signup(body: SignupIn): return not_implemented()


@auth.post("/verify-otp", status_code=201, response_model=ApiResponse[AuthUser], responses=errors(400, 401),
           summary="Finish signup: checks OTP(s) and creates the user")
def verify_otp(body: VerifyOtpIn): return not_implemented()


@auth.post("/login-otp", response_model=ApiResponse[MessageOut], responses=errors(400, 403, 404),
           summary="Send a login OTP by SMS (valid 5 min)")
def login_otp(body: LoginOtpIn): return not_implemented()


@auth.post("/signin", response_model=ApiResponse[SigninOut], responses=errors(400, 401, 403),
           summary="Sign in with phone + password or phone + OTP; returns a 7-day JWT")
def signin(body: SigninIn): return not_implemented()


@auth.post("/forgot-password", response_model=ApiResponse[ForgotPasswordOut], responses=errors(400, 404),
           summary="Send a 6-digit reset code by SMS (valid 15 min)")
def forgot_password(body: ForgotPasswordIn): return not_implemented()


@auth.post("/reset-password", response_model=ApiResponse[Literal[True]], responses=errors(400, 401))
def reset_password(body: ResetPasswordIn): return not_implemented()


@auth.post("/refresh-token", response_model=ApiResponse[TokenOut], responses=errors(400, 401),
           summary="Exchange a still-valid JWT for a new 7-day one")
def refresh_token(body: RefreshIn): return not_implemented()


# ==========================================================================
# Users and profiles  (/users)  — every route needs login
# ==========================================================================

ProfileStatus = Literal["PENDING", "APPROVED", "REJECTED"]


class Address(Model):
    country: Literal["India"]
    state: Literal["Jharkhand"]
    district: str = Field(min_length=1)
    block: str = Field(min_length=1)
    village: str = Field(min_length=1)
    pincode: constr(pattern=r"^\d{6}$")
    restAddress: str = Field(min_length=10)


class CreateProfileIn(Model):
    address: Address


class Profile(Model):
    accountId: str = Field(examples=["ECO123456781234"], description="15-char id; used as accountId everywhere")
    userId: str
    role: Literal["USER", "ADMIN"]
    status: ProfileStatus
    verifiedBy: Optional[str] = None
    verifiedAt: Optional[Timestamp] = None
    address: Address
    submittedAt: Optional[Timestamp] = None
    updatedAt: Optional[Timestamp] = None


class MyProfiles(Model):
    user: AuthUser
    profiles: list[Profile]


class UserRow(Model):
    id: str
    name: str
    phone: str
    email: Optional[str] = None
    status: UserStatus
    createdAt: Optional[Timestamp] = None


class ApplicationUser(Model):
    id: str
    name: str
    phone: str
    email: Optional[str] = None


class ProfileApplication(Model):
    profile: Profile
    user: ApplicationUser


class ProcessApplicationIn(Model):
    status: Literal["APPROVED", "REJECTED"]


users = APIRouter(prefix="/users", tags=["Users"], dependencies=AUTH)


@users.get("/me", response_model=ApiResponse[MyProfiles], responses=errors(401, 404))
def my_profiles(): return not_implemented()


@users.post("/me/create-profile", status_code=201, response_model=ApiResponse[Profile], responses=errors(400, 401, 404),
            summary="Apply for a household profile (starts PENDING)")
def create_profile(body: CreateProfileIn): return not_implemented()


@users.get("/", dependencies=ADMIN, response_model=ApiResponse[Page[UserRow]], responses=errors(401, 403))
def list_users(search: Optional[str] = None, page: int = 1, limit: int = 10): return not_implemented()


@users.get("/details/{userId}", dependencies=ADMIN, response_model=ApiResponse[MyProfiles], responses=errors(401, 403, 404))
def user_details(userId: str): return not_implemented()


@users.get("/profile-applications", dependencies=ADMIN, response_model=ApiResponse[Page[ProfileApplication]],
           responses=errors(401, 403), summary="Pending profile applications")
def profile_applications(search: Optional[str] = None, page: int = 1, limit: int = 10): return not_implemented()


@users.patch("/profile-applications/{applicationId}/process", dependencies=ADMIN, response_model=ApiResponse[Profile],
             responses=errors(400, 401, 403, 404), summary="Approve or reject a profile (applicationId = accountId)")
def process_application(body: ProcessApplicationIn, applicationId: str = Path(description="The profile's accountId")):
    return not_implemented()


# ==========================================================================
# Wallets  (/wallets)  packages/shared/src/wallet.dto.ts
# ==========================================================================


class LinkWalletIn(Model):
    walletAddress: constr(pattern=r"^0x[a-fA-F0-9]{40}$")
    privyUserId: str = Field(min_length=1)
    email: Optional[EmailStr] = None


class Wallet(Model):
    id: str
    userId: str
    address: str
    privyUserId: str
    createdAt: Optional[Timestamp] = None
    updatedAt: Optional[Timestamp] = None


class Balance(Model):
    balance: str = Field(description="CREDIT minus DEBIT from the ledger, as a string", examples=["12"])
    pendingOnChain: int = Field(description="Sum of PENDING (not yet minted) amounts")
    source: Literal["ledger"] = "ledger"


class Transaction(Model):
    id: str
    accountId: str
    userId: str
    createdByAdminId: Optional[str] = None
    amount: int
    type: Literal["CREDIT", "DEBIT"]
    status: Literal["PENDING", "COMPLETED", "FAILED"]
    referenceId: str
    referenceType: str = Field(examples=["ACTIVITY_REWARD"])
    privyTxHash: Optional[str] = None
    metadata: Json = {}
    createdAt: Timestamp
    updatedAt: Timestamp


wallets = APIRouter(prefix="/wallets", tags=["Wallets"], dependencies=AUTH)


@wallets.post("/link", response_model=ApiResponse[Wallet], responses=errors(400, 401, 403),
              summary="Link a Privy wallet (needs an APPROVED profile)")
def link_wallet(body: LinkWalletIn): return not_implemented()


@wallets.get("/me", response_model=ApiResponse[Wallet], responses=errors(401, 404))
def my_wallet(): return not_implemented()


@wallets.get("/me/balance", response_model=ApiResponse[Balance], responses=errors(401),
             summary="Balance from the ledger (no wallet needed)")
def my_balance(): return not_implemented()


@wallets.get("/me/transactions", response_model=ApiResponse[Page[Transaction]], responses=errors(401))
def my_transactions(page: int = 1, limit: int = 20,
                    startDate: Optional[str] = Query(None, description="ISO date"),
                    endDate: Optional[str] = Query(None, description="ISO date")):
    return not_implemented()


# ==========================================================================
# Activities, events, participations, submissions, tokens  (/activities)
# packages/shared/src/activity.dto.ts
# ==========================================================================

RoundStatus = Literal["PENDING", "APPROVED", "REJECTED"]
ReviewReason = Literal[
    "NOT_A_TREE", "WRONG_TREE", "DEAD_OR_DYING", "PHOTO_UNCLEAR", "WRONG_LOCATION", "DUPLICATE",
    "NOT_A_REGISTRATION", "REGISTRATION_UNREADABLE", "DETAILS_MISMATCH", "NOT_WASTE_DISPOSAL", "OTHER",
]
TokenState = Literal["ACTIVE", "LAPSED", "PENDING", "DEAD"]


class ActivityVersion(Model):
    id: str
    version: str = Field(examples=["0.1"])
    creationSchema: Json = Field(description="JSON Schema the organiser fills to create an event")
    participationSchema: Json = Field(description="JSON Schema the household fills to join / submit")


class ActivityType(Model):
    id: str
    typeIdentifier: str = Field(examples=["TREE_PLANTATION", "GREEN_OLYMPIAD", "WASTE_DISPOSAL"])
    name: str
    description: Optional[str] = None
    isActive: bool
    versions: list[ActivityVersion]


class Event(Model):
    id: str
    activityVersionId: str
    title: str
    description: str
    creationData: Json = Field(description="Organiser's form; `rewards` (first value = amount) and `maxTokensPerProfile` are read by the API")
    eligibilityRules: Json
    isActive: bool
    startDate: Timestamp
    endDate: Optional[Timestamp] = None
    createdAt: Timestamp
    updatedAt: Optional[Timestamp] = None


class CreateEventIn(Model):
    activityVersionId: str
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    creationData: Json
    eligibilityRules: Json
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    # Server also rejects minAge > maxAge in creationData/eligibilityRules (400).


class UpdateEventIn(Model):
    """Any subset of CreateEventIn; the minAge <= maxAge rule still applies."""

    activityVersionId: Optional[str] = None
    title: Optional[str] = Field(None, min_length=1)
    description: Optional[str] = Field(None, min_length=1)
    creationData: Optional[Json] = None
    eligibilityRules: Optional[Json] = None
    startDate: Optional[str] = None
    endDate: Optional[str] = None


class PublicEvent(Model):
    id: str
    title: str
    description: str
    startDate: Timestamp
    endDate: Optional[Timestamp] = None
    createdAt: Timestamp
    participationSchema: Optional[Json] = None
    activityTypeIdentifier: Optional[str] = None


class ParticipateIn(Model):
    accountId: str = Field(description="Which of the user's profiles joins")
    participationData: Json


class Participation(Model):
    id: str
    eventId: str
    accountId: str
    userId: Optional[str] = None
    participationData: Json
    joinedAt: Timestamp


class MyActivity(Model):
    participationId: str
    eventId: str
    eventTitle: str
    activityTypeIdentifier: str
    joinedAt: Timestamp


class EventParticipant(Model):
    participationId: str
    userId: str
    userName: str
    userPhone: str
    participationData: Json
    joinedAt: Timestamp


class SubmissionRound(Model):
    id: str
    submittedAt: Timestamp
    data: Json = Field(description="The household's form, e.g. photoUrl, videoUrl, latitude, longitude")
    status: RoundStatus
    verifierResponse: Optional[Json] = None
    reviewedAt: Optional[Timestamp] = None
    reason: Optional[ReviewReason] = None
    note: Optional[str] = None


class SubmissionThread(Model):
    """One `event_submissions` row: a named thread (one tree = one token) holding its rounds in `history`."""

    id: str
    participationId: str
    name: str
    status: RoundStatus
    history: list[SubmissionRound]
    createdAt: Timestamp
    updatedAt: Timestamp
    user: Optional[Any] = None


class SubmissionActivity(Model):
    typeIdentifier: str
    version: str
    eventTitle: str


class MySubmissionsOut(Model):
    success: Literal[True] = True
    data: list[SubmissionThread]
    activity: Optional[SubmissionActivity] = Field(None, description="Lets the app pick the right form")


class CreateThreadIn(Model):
    accountId: str = Field(description="Ignored: the signed-in user's own profile is used")
    name: str = Field(min_length=1, max_length=255)


class RoundIn(Model):
    accountId: str
    data: Json


class AutoVerification(Model):
    decision: Literal["approved", "pending", "checking"]
    credited: int
    message: str


class SubmitRoundOut(SubmissionThread):
    verification: Optional[AutoVerification] = Field(
        None, description="Only for activities with an automatic rule (waste disposal); null otherwise")


class ReviewIn(Model):
    status: Literal["APPROVED", "REJECTED"]
    reason: Optional[ReviewReason] = Field(None, description="Required when REJECTED")
    note: Optional[str] = Field(None, max_length=500)
    verifierResponse: Optional[Json] = Field(None, description="e.g. { coinReward } to override the amount")

    @model_validator(mode="after")
    def reason_on_reject(self):
        if self.status == "REJECTED" and not self.reason:
            raise ValueError("A reason is required when rejecting a submission")
        return self


class AdminTokens(Model):
    byState: dict[str, int]
    total: int
    granted: int
    cap: int


class AdminSubmissionsOut(Model):
    threads: list[SubmissionThread]
    event: Optional[Json] = None
    activityVersion: Optional[Json] = None
    user: Optional[Json] = None
    tokens: Optional[AdminTokens] = Field(None, description="Tree plantation only")


class EventSubmissionRow(Model):
    """One thread in the event-wide list, with its owner attached."""

    user: Optional[Json] = None


class Token(Model):
    token_code: str = Field(examples=["t11"], description="t<batch><tree>")
    submission_id: str
    event_id: str
    event_title: str
    batch_no: int
    tree_no: int
    state: TokenState
    last_proof: Optional[Timestamp] = None
    expires_at: Optional[Timestamp] = None


class Benefit(Model):
    id: str
    label: str
    place: Optional[str] = None
    live: bool
    earned: bool
    shortfall: int
    amount: Optional[float] = None
    unit: Optional[str] = None
    threshold: int


class Entitlement(Model):
    assessedOn: Timestamp = Field(description="Midnight on the 1st of this month")
    activeAtAssessment: int
    activeNow: int
    changeSinceAssessment: int
    benefits: list[Benefit]


class MyTokensOut(Model):
    tokens: list[Token]
    summary: dict[str, int] = Field(description="Count per state")
    windowMins: int
    windowDays: int
    entitlement: Entitlement


class TreeDeadIn(Model):
    reason: str = Field(min_length=1)


class TokenStateOut(Model):
    state: TokenState
    last_proof: Optional[Timestamp] = None
    expires_at: Optional[Timestamp] = None


class CheckFinding(Model):
    checkId: str
    checkVersion: str
    outcome: Literal["pass", "fail", "skipped", "error"]
    score: Optional[float] = None
    detail: str
    data: Optional[Json] = None


class CheckRow(Model):
    checkId: str = Field(examples=["media.video", "vision.identify", "photo.similarity"])
    checkVersion: str
    label: str
    description: str
    onFail: Literal["block", "flag"]
    finding: Optional[CheckFinding] = None


class RoundCheckReport(Model):
    recorded: bool
    running: Optional[bool] = Field(None, description="True when checks are still running; poll again")
    checks: list[CheckRow]


activities = APIRouter(prefix="/activities", tags=["Activities & events"])

# --- household (login) ---


@activities.get("/events/public", dependencies=AUTH, response_model=OkPage[PublicEvent], responses=errors(401),
                summary="Active events a household can join")
def public_events(search: Optional[str] = None, page: int = 1, limit: int = 10,
                  startDate: Optional[str] = None, endDate: Optional[str] = None):
    return not_implemented()


@activities.get("/events/public/{eventId}", dependencies=AUTH, response_model=Ok[PublicEvent], responses=errors(401, 404))
def public_event(eventId: str): return not_implemented()


@activities.post("/events/public/{eventId}/participate", dependencies=AUTH, status_code=201,
                 response_model=Ok[Participation], responses=errors(400, 401, 403, 404, 409),
                 summary="Join an event (eligibility rules are checked)")
def participate(eventId: str, body: ParticipateIn): return not_implemented()


@activities.get("/tokens/my", dependencies=AUTH, response_model=Ok[MyTokensOut], responses=errors(401, 404),
                summary="The household's tree tokens and this month's benefits")
def my_tokens(): return not_implemented()


@activities.get("/participations/my", dependencies=AUTH, response_model=OkPage[MyActivity], responses=errors(401),
                summary="Events the signed-in household joined (accountId query is ignored)")
def my_participations(search: Optional[str] = None, page: int = 1, limit: int = 10): return not_implemented()


@activities.get("/participations/my/{participationId}/submissions", dependencies=AUTH,
                response_model=MySubmissionsOut, responses=errors(401, 404))
def my_submissions(participationId: str): return not_implemented()


@activities.post("/participations/my/{participationId}/submissions", dependencies=AUTH, status_code=201,
                 response_model=Ok[SubmissionThread], responses=errors(400, 401, 404),
                 summary="Create a submission thread (e.g. one per tree)")
def create_thread(participationId: str, body: CreateThreadIn): return not_implemented()


@activities.post("/participations/my/{participationId}/submissions/{threadId}/rounds", dependencies=AUTH,
                 status_code=201, response_model=Ok[SubmitRoundOut], responses=errors(400, 401, 404, 409),
                 summary="Submit a round (photo/video); checks run in the background")
def submit_round(participationId: str, threadId: str, body: RoundIn): return not_implemented()


@activities.patch("/participations/my/{participationId}/submissions/{threadId}/rounds/{submissionId}",
                  dependencies=AUTH, response_model=Ok[SubmissionThread], responses=errors(400, 401, 404))
def update_round(participationId: str, threadId: str, submissionId: str, body: RoundIn): return not_implemented()


# --- admin / officer ---


@activities.get("/", dependencies=ADMIN, response_model=Ok[list[ActivityType]], responses=errors(401, 403),
                summary="Activity templates with their versions and schemas")
def activity_templates(search: Optional[str] = None): return not_implemented()


@activities.patch("/tokens/{submissionId}/dead", dependencies=ADMIN, response_model=Ok[TokenStateOut],
                  responses=errors(400, 401, 403, 404), summary="Record a tree as dead (permanent)")
def mark_tree_dead(submissionId: str, body: TreeDeadIn): return not_implemented()


@activities.get("/submissions/rounds/{roundId}/checks", dependencies=ADMIN, response_model=Ok[RoundCheckReport],
                responses=errors(401, 403), summary="Automatic check findings for one round (waits up to 8 s)")
def round_checks(roundId: str): return not_implemented()


@activities.post("/events", dependencies=ADMIN, status_code=201, response_model=Ok[Event], responses=errors(400, 401, 403))
def create_event(body: CreateEventIn): return not_implemented()


@activities.get("/events", dependencies=ADMIN, response_model=OkPage[Event], responses=errors(401, 403))
def list_events(search: Optional[str] = None, page: int = 1, limit: int = 10,
                startDate: Optional[str] = None, endDate: Optional[str] = None):
    return not_implemented()


@activities.get("/events/{eventId}", dependencies=ADMIN, response_model=Ok[Event], responses=errors(401, 403, 404))
def get_event(eventId: str): return not_implemented()


@activities.patch("/events/{eventId}", dependencies=ADMIN, response_model=Ok[Event], responses=errors(400, 401, 403, 404))
def update_event(eventId: str, body: UpdateEventIn): return not_implemented()


@activities.delete("/events/{eventId}", dependencies=ADMIN, response_model=Ok[Event], responses=errors(401, 403, 404),
                   summary="Soft delete (isActive = false)")
def delete_event(eventId: str): return not_implemented()


@activities.get("/events/{eventId}/participants", dependencies=ADMIN, response_model=OkPage[EventParticipant],
                responses=errors(401, 403))
def event_participants(eventId: str, search: Optional[str] = None, page: int = 1, limit: int = 10):
    return not_implemented()


@activities.get("/events/{eventId}/submissions", dependencies=ADMIN, response_model=OkPage[SubmissionThread],
                responses=errors(401, 403))
def event_submissions(eventId: str, search: Optional[str] = None, page: int = 1, limit: int = 10):
    return not_implemented()


@activities.get("/participations/{participationId}/submissions", dependencies=ADMIN,
                response_model=Ok[AdminSubmissionsOut], responses=errors(401, 403, 404))
def admin_submissions(participationId: str): return not_implemented()


@activities.patch("/participations/{participationId}/submissions/{threadId}/rounds/{submissionId}/review",
                  dependencies=ADMIN, response_model=Ok[SubmissionThread], responses=errors(400, 401, 403, 404, 409),
                  summary="Officer approves (credits the reward) or rejects a round")
def review_round(participationId: str, threadId: str, submissionId: str, body: ReviewIn): return not_implemented()


# ==========================================================================
# Votes / polls  (/votes)  packages/shared/src/vote.dto.ts
# ==========================================================================


class Mechanism(Model):
    id: str = Field(examples=["linear", "weighted"])
    name: str


class PollChoice(Model):
    id: str
    pollId: str
    text: str


class Poll(Model):
    id: str
    title: str
    description: Optional[str] = None
    adminId: str
    calculationType: str
    status: str = Field(examples=["DRAFT", "ACTIVE", "CLOSED"])
    endTime: Optional[Timestamp] = None
    results: Optional[Any] = None
    createdAt: Optional[Timestamp] = None
    updatedAt: Optional[Timestamp] = None
    choices: Optional[list[PollChoice]] = None


class PollWithVote(Poll):
    userVote: Optional[str] = Field(None, description="choiceId the caller voted for")


class CreatePollIn(Model):
    title: str = Field(min_length=3)
    description: Optional[str] = None
    calculationType: str = Field(min_length=1, description="A mechanism id from /votes/mechanisms")
    endTime: Optional[Timestamp] = None
    choices: list[str] = Field(min_length=2)


class CastVoteIn(Model):
    choiceId: str = Field(description="uuid")


class SuccessMessage(Model):
    success: bool
    message: str


votes = APIRouter(prefix="/votes", tags=["Votes"])


@votes.get("/mechanisms", response_model=Ok[list[Mechanism]], summary="Public: counting methods")
def mechanisms(): return not_implemented()


@votes.post("/polls", dependencies=ADMIN, response_model=Ok[Poll], responses=errors(400, 401, 403))
def create_poll(body: CreatePollIn): return not_implemented()


@votes.post("/polls/{id}/activate", dependencies=ADMIN, response_model=Ok[Any], responses=errors(401, 403, 404))
def activate_poll(id: str): return not_implemented()


@votes.post("/polls/{id}/close", dependencies=ADMIN, response_model=Ok[SuccessMessage], responses=errors(401, 403, 404))
def close_poll(id: str): return not_implemented()


@votes.get("/polls", dependencies=AUTH, response_model=OkPage[Poll], responses=errors(401),
           summary="Active polls (admins passing their profileId also see drafts/closed)")
def list_polls(profileId: Optional[str] = None, page: int = 1, limit: int = 20): return not_implemented()


@votes.get("/polls/{id}", dependencies=AUTH, response_model=Ok[PollWithVote], responses=errors(401, 404))
def get_poll(id: str): return not_implemented()


@votes.post("/polls/{id}/vote", dependencies=AUTH, response_model=Ok[SuccessMessage], responses=errors(400, 401, 404))
def cast_vote(id: str, body: CastVoteIn): return not_implemented()


# ==========================================================================
# Upload  (/upload)
# ==========================================================================


class PhotoUploadOut(Model):
    uploadUrl: str = Field(description="PUT the photo bytes here (one shot, Supabase Storage)")
    publicUrl: str
    path: str
    bucket: str = "submissions"


class VideoStartIn(Model):
    ext: Literal["mp4", "mov", "3gp"] = "mp4"
    bytes: int = Field(gt=0, le=200 * 1024 * 1024)


class PartUrl(Model):
    partNumber: int
    url: str


class VideoStartOut(Model):
    provider: Literal["r2"] = "r2"
    key: str = Field(examples=["videos/<userId>/1700000000000-abc123.mp4"])
    uploadId: str
    partSize: int
    parts: list[PartUrl]
    publicUrl: str


class PartDone(Model):
    partNumber: int = Field(ge=1, le=10000)
    etag: str = Field(min_length=1)


class VideoCompleteIn(Model):
    key: str = Field(description="Must be inside videos/<your userId>/ (else 403)")
    uploadId: str
    parts: list[PartDone] = Field(min_length=1, max_length=10000)


class VideoCompleteOut(Model):
    publicUrl: str


class VideoAbortIn(Model):
    key: str
    uploadId: str


class AbortedOut(Model):
    aborted: bool


upload = APIRouter(prefix="/upload", tags=["Upload"], dependencies=AUTH)


@upload.get("/signature", response_model=Ok[PhotoUploadOut], responses=errors(401, 409, 500, 502),
            summary="One-shot signed URL for a submission photo (409 if a video ext is asked)")
def photo_signature(ext: Literal["jpg", "jpeg", "png", "webp", "heic"] = "jpg"): return not_implemented()


@upload.post("/video/start", response_model=Ok[VideoStartOut], responses=errors(400, 401, 413, 503),
             summary="Start a multipart R2 upload; PUT each part to its URL and keep the ETag")
def video_start(body: VideoStartIn): return not_implemented()


@upload.post("/video/complete", response_model=Ok[VideoCompleteOut], responses=errors(400, 401, 403, 502, 503))
def video_complete(body: VideoCompleteIn): return not_implemented()


@upload.post("/video/abort", response_model=Ok[AbortedOut], responses=errors(400, 401, 403))
def video_abort(body: VideoAbortIn): return not_implemented()


# ==========================================================================
# Verifier  (/verifier)  — branch verifier-r2 only. packages/shared/src/verifier.dto.ts
# Same JSON as the Vercel trial (verifier_trial.py).
# ==========================================================================

from verifier_models import (  # noqa: E402  (shared with the Vercel trial)
    EventOption,
    SaveEventIn,
    SubmissionEnvelope,
    SubmitAccepted,
    VerifierEvent,
    VerifierStatus,
)

verifier = APIRouter(prefix="/verifier", tags=["Verifier (branch verifier-r2)"])

Template = Path(description="Activity template", examples=["tree_plantation"], pattern=r"^[A-Za-z0-9_-]{1,64}$")
Version = Path(description="Prompt version", examples=["v2"], pattern=r"^[A-Za-z0-9_-]{1,64}$")


@verifier.put("/{template}/{version}/events/{eventId}", dependencies=ADMIN, response_model=Ok[VerifierEvent],
              responses=errors(400, 401, 403, 409), summary="Save the event's drive options as a draft")
def save_verifier_event(body: SaveEventIn, eventId: Id64, template: str = Template, version: str = Version):
    return not_implemented()


@verifier.post("/{template}/{version}/events/{eventId}/publish", dependencies=ADMIN, response_model=Ok[VerifierEvent],
               responses=errors(401, 403, 404, 409), summary="Publish and lock the options (prompt + hash frozen)")
def publish_verifier_event(eventId: Id64, template: str = Template, version: str = Version): return not_implemented()


@verifier.get("/{template}/{version}/events/{eventId}/options", dependencies=AUTH, response_model=Ok[list[EventOption]],
              responses=errors(401, 404, 409), summary="Options of a published event (409 if not published)")
def verifier_options(eventId: Id64, template: str = Template, version: str = Version): return not_implemented()


@verifier.post("/{template}/{version}/submissions", dependencies=AUTH, status_code=202,
               response_model=Ok[SubmitAccepted | VerifierStatus],
               responses={200: {"model": Ok[VerifierStatus], "description": "Same body sent again: stored result"},
                          **errors(400, 401, 409, 503)},
               summary="Submit a round; the LLM / recitation check runs in the background")
def verifier_submit(body: SubmissionEnvelope, template: str = Template, version: str = Version): return not_implemented()


@verifier.get("/{template}/{version}/events/{eventId}/submissions/{participationId}/{seqNum}", dependencies=AUTH,
              response_model=Ok[VerifierStatus], responses=errors(401, 404),
              summary="Status and verdict of the caller's own submission (poll until `checked`)")
def verifier_status(eventId: Id64, participationId: Id64, seqNum: int = Path(ge=1, le=999999),
                    template: str = Template, version: str = Version):
    return not_implemented()


# ==========================================================================
# App
# ==========================================================================


def build() -> FastAPI:
    app = FastAPI(
        title="Eco-coin API (Hetzner)",
        version="2026-11-13",
        description=__doc__,
        servers=[{"url": "https://upload.escache.org/ecocoin/api/v1", "description": "Hetzner (pm2 ecocoin-api)"},
                 {"url": "http://localhost:3006/api/v1", "description": "Local"}],
    )
    for r in (auth, users, wallets, activities, votes, upload, verifier):
        app.include_router(r)
    return app


app = build()
