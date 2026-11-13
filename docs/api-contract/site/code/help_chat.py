"""Help Chat backend: apps/help-chat (Hono), branch help-chat (a8caf11), on Hetzner.

Base URL: https://upload.escache.org/ecocoin/help   (pm2 `ecocoin-help`, 127.0.0.1:3010)
The verifier trial reaches /api/help/chat through a same-origin Vercel rewrite.

No sign-in. Rate limit: 30 questions per hour per IP (RATE_LIMIT_PER_HOUR).
CORS: ALLOWED_ORIGINS plus localhost. Errors are `{ "error": "..." }`.
"""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Security
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from pydantic import Field, constr

from common import HelpError, Model, errors, not_implemented

report_secret = APIKeyHeader(name="X-Report-Secret", scheme_name="HelpReportSecret",
                             description="HELP_REPORT_SECRET (24+ chars). Server-to-server only")
optional_bearer = HTTPBearer(auto_error=False, scheme_name="EcoCoinJWT",
                             description="Optional eco-coin JWT; passed to read-only account tools")

Helper = Literal["guide", "rewards", "account", "status", "general"]
Date = constr(pattern=r"^\d{4}-\d{2}-\d{2}$")


def E(*codes: int):
    return errors(*codes, model=HelpError)


class ChatMessage(Model):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1)


class ChatIn(Model):
    messages: list[ChatMessage] = Field(min_length=1, description="Last 10 kept; must end with a user message")
    screen: Optional[str] = Field(None, description="App screen the user is on")
    lang: Optional[str] = Field(None, examples=["en", "hi", "bn"])


class ScreenLink(Model):
    label: str
    screen: str


class ChatOut(Model):
    reply: str
    helper: Helper
    tools_used: list[str]
    link: Optional[ScreenLink] = None


class HealthOut(Model):
    ok: bool
    model: str = Field(examples=["gpt-oss-120b"])
    llm_configured: bool
    help_pages: int


class ReportIn(Model):
    from_: Date = Field(alias="from", description="IST calendar day, inclusive")
    to: Date = Field(description="IST calendar day, inclusive; range up to 92 days")


class DayCount(Model):
    day: str
    questions: int


class TopQuestion(Model):
    question: str
    count: int
    helper: str


class NotAnswered(Model):
    at: str
    question: str
    helper: str
    outcome: str


class Summary(Model):
    en: str
    hi: str


class Report(Model):
    from_: str = Field(alias="from")
    to: str
    total: int
    per_day: list[DayCount]
    per_helper: dict[str, int]
    per_language: dict[str, int]
    per_outcome: dict[str, int] = Field(description="answered | in_app | no_answer | fallback")
    top_questions: list[TopQuestion]
    not_answered: list[NotAnswered]
    summary: Optional[Summary] = None
    summary_error: Optional[str] = None


r = APIRouter(prefix="/api/help", tags=["Help chat"])


@r.get("/health", response_model=HealthOut)
def health(): return not_implemented()


@r.post("/chat", response_model=ChatOut, responses=E(400, 429),
        summary="One chat turn (helper router + LLM with read-only tools); logged privately without IP")
def chat(body: ChatIn, _: Optional[HTTPAuthorizationCredentials] = Security(optional_bearer)): return not_implemented()


@r.post("/report", response_model=Report, responses=E(400, 401, 503),
        summary="Admin report over the question log (called by the verifier trial's /api/help-report)")
def report(body: ReportIn, _: str = Security(report_secret)): return not_implemented()


def build() -> FastAPI:
    app = FastAPI(
        title="Eco-coin Help Chat (Hetzner)",
        version="2026-11-13",
        description=__doc__,
        servers=[{"url": "https://upload.escache.org/ecocoin/help"}, {"url": "http://127.0.0.1:3010"}],
    )
    app.include_router(r)
    return app


app = build()
