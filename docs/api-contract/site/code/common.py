"""Shared shapes used by every eco-coin backend contract.

This package is a CONTRACT, not an implementation: every route raises 501.
It mirrors what the TypeScript services actually accept and return, so the
generated OpenAPI documents can be handed to the mobile app, the mini-app and
anyone writing a client. See README.md for where each route was read from.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Generic, Literal, Optional, TypeVar

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")

Json = dict[str, Any]
"""A free-form JSON object (a Postgres jsonb column or a JSON-Schema-driven form)."""


class Model(BaseModel):
    """Base for every model: keep unknown fields, since the services add fields over time."""

    model_config = ConfigDict(extra="allow", populate_by_name=True)


# --------------------------------------------------------------------------
# Response envelopes of the eco-coin Express API (apps/api)
# --------------------------------------------------------------------------


class ApiResponse(Model, Generic[T]):
    """`new ApiResponse(status, data, message)` in apps/api/src/utils/api-response.ts.

    Used by the auth, users and wallets modules.
    """

    statusCode: int = Field(examples=[200])
    success: bool = Field(examples=[True])
    message: str = Field(examples=["Success"])
    data: T


class Ok(Model, Generic[T]):
    """`{ success: true, data }`. Used by activities, votes, upload, verifier and recitation routes."""

    success: Literal[True] = True
    data: T


class PageMeta(Model):
    total: int
    page: int
    limit: int
    totalPages: int


class Page(Model, Generic[T]):
    """`{ data, meta }` returned by paginated services (inside ApiResponse.data for users and wallets)."""

    data: list[T]
    meta: PageMeta


class OkPage(Model, Generic[T]):
    """`{ success: true, data: [...], meta }`: paginated list spread at the top level (activities, votes)."""

    success: Literal[True] = True
    data: list[T]
    meta: PageMeta


class ApiErrorBody(Model):
    """Every error from the Express API (global error handler in apps/api/src/app.ts).

    Zod validation failures become 400 with the issue messages joined by '; '.
    """

    statusCode: int = Field(examples=[400])
    success: Literal[False] = False
    message: str = Field(examples=["Some of the details sent were not valid"])


class MessageError(Model):
    """Error body of the Vercel verifier trial: `{ message }` (worker routes also add `success: false`)."""

    message: str
    success: Optional[bool] = None


class HelpError(Model):
    """Error body of the Help Chat backend: `{ error }`."""

    error: str


def errors(*codes: int, model: type[BaseModel] = ApiErrorBody) -> dict[int | str, dict[str, Any]]:
    """OpenAPI `responses=` entries for the listed error codes."""
    text = {
        400: "Bad input",
        401: "Not signed in, or the token/secret is wrong",
        403: "Signed in but not allowed (not an admin, or not your file)",
        404: "Not found",
        405: "Wrong method",
        409: "Conflict (already exists, already published, already decided)",
        413: "Too large",
        415: "Wrong file type",
        429: "Rate limit",
        500: "Server error",
        502: "Upstream (storage, Supabase, Help Chat server) failed",
        503: "Not set up on this server (missing env/secret)",
    }
    return {c: {"model": model, "description": text.get(c, "Error")} for c in codes}


def not_implemented() -> Any:
    """Every route in this contract is a stub."""
    raise HTTPException(status_code=501, detail="Contract stub: the real service is TypeScript (see README).")


Timestamp = datetime
"""ISO 8601 string on the wire."""
