"""Contract tests: run with `pytest` in this folder."""
import hashlib
import hmac
import json
import time

import pytest
from fastapi.testclient import TestClient

from app import EXAMPLE_LEASE, MB, RECITAL_REQUEST, app

c = TestClient(app)
AUTH = {"Authorization": "Bearer test-jwt"}
UP = "up_7f3c9a1b2c"
H = "a" * 64


def signed(body: dict, secret: str = "s1", t: int | None = None) -> tuple[bytes, dict]:
    raw = json.dumps(body).encode()
    t = int(time.time()) if t is None else t
    sig = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    return raw, {"X-Tapatap-Signature": f"t={t},v1={sig}", "Content-Type": "application/json"}


def form(fields: dict) -> dict:
    """multipart/form-data fields, as the phone sends them to POST /v1/uploads."""
    return {k: (None, str(v)) for k, v in fields.items()}


def assert_error(r, code):
    assert r.status_code == code, r.text
    body = r.json()
    assert body["statusCode"] == code and body["success"] is False and body["message"]


def submission(**data):
    return {"meta": {"eventId": "neem-1", "activityVersion": "v2", "participationId": "part-1", "seqNum": 1, "optionId": "neem"},
            "data": data}


# routes are versioned and the old ones are gone

def test_paths_are_versioned():
    paths = set(app.openapi()["paths"])
    assert all(p.startswith(("/v1/", "/ml/v1/")) for p in paths), paths
    for old in ("/api/v1/upload/signature", "/api/v1/upload/video/start", "/api/v1/recitations/worker/claim"):
        assert old not in paths


def test_errors_are_declared():
    for path, ops in app.openapi()["paths"].items():
        for op in ops.values():
            codes = {int(k) for k in op["responses"] if k.isdigit()} & {400, 401, 404, 409}
            assert codes, f"{path} declares no error replies"
            for k in codes:
                assert op["responses"][str(k)]["content"]["application/json"]["schema"]["$ref"].endswith("/ErrorBody")


# uploads

def test_photo_upload_is_one_signed_put():
    r = c.post("/v1/uploads", headers=AUTH, files=form({"kind": "photo", "mime": "image/jpeg", "bytes": 612345, "sha256": H}))
    assert r.status_code == 201
    d = r.json()["data"]
    assert d["put"]["headers"] == {"Content-Type": "image/jpeg", "Content-Length": "612345"}
    assert d["multipart"] is None and "user" not in d["put"]["url"]


def test_video_upload_is_10mb_parts():
    r = c.post("/v1/uploads", headers=AUTH, files=form({"kind": "video", "mime": "video/mp4", "bytes": 95 * MB, "sha256": H}))
    d = r.json()["data"]["multipart"]
    assert d["partCount"] == 10 and len(d["parts"]) == 10


@pytest.mark.parametrize("body", [
    {"kind": "photo", "mime": "image/svg+xml", "bytes": 100, "sha256": H},
    {"kind": "photo", "mime": "image/heic", "bytes": 100, "sha256": H},
    {"kind": "photo", "mime": "image/jpeg", "bytes": 5 * MB + 1, "sha256": H},
    {"kind": "video", "mime": "video/mp4", "bytes": 200 * MB + 1, "sha256": H},
])
def test_upload_limits(body):
    assert_error(c.post("/v1/uploads", headers=AUTH, files=form(body)), 400)


def test_upload_takes_form_data_not_json():
    op = app.openapi()["paths"]["/v1/uploads"]["post"]["requestBody"]["content"]
    assert list(op) == ["multipart/form-data"]
    assert c.post("/v1/uploads", json={"kind": "photo", "mime": "image/jpeg", "bytes": 1, "sha256": H}).status_code == 422


def test_no_login_needed_on_v1():
    assert c.post("/v1/uploads", files=form({"kind": "photo", "mime": "image/jpeg", "bytes": 1, "sha256": H})).status_code == 201
    for path, ops in app.openapi()["paths"].items():
        if path.startswith("/v1/verifier") or path.startswith("/v1/uploads"):
            for op in ops.values():
                assert "401" not in op["responses"], path


def test_complete_and_resume():
    r = c.post(f"/v1/uploads/{UP}/complete", headers=AUTH, json={"parts": [{"partNumber": 1, "etag": "e1"}, {"partNumber": 2, "etag": "e2"}]})
    assert r.json()["data"]["status"] == "uploaded"
    assert_error(c.post(f"/v1/uploads/{UP}/complete", headers=AUTH, json={"parts": [{"partNumber": 2, "etag": "e2"}]}), 400)
    d = c.get(f"/v1/uploads/{UP}", headers=AUTH).json()["data"]
    assert d["status"] == "pending" and [p["partNumber"] for p in d["missingParts"]] == [7, 8, 10]


# submissions

def test_submit_with_upload_ids():
    r = c.post("/v1/verifier/tree_plantation/v2/submissions", headers=AUTH, json=submission(photoUploadIds=[UP]))
    assert r.status_code == 202 and r.json()["data"]["checkKind"] == "image_assess"


@pytest.mark.parametrize("data", [
    {},
    {"photoUrls": ["https://example.com/a.jpg"]},
    {"photoUploadIds": [UP], "videoUrl": "https://example.com/v.mp4"},
    {"photoUploadIds": ["https://example.com/a.jpg"]},
    {"photoUploadIds": [UP, UP]},
    {"photoUploadIds": [UP] * 4},
])
def test_submit_rejects_urls_and_bad_evidence(data):
    assert_error(c.post("/v1/verifier/tree_plantation/v2/submissions", headers=AUTH, json=submission(**data)), 422)


def test_status_photo_and_recital_envelopes():
    d = c.get("/v1/verifier/tree_plantation/v2/events/neem-1/submissions/part-1/1", headers=AUTH).json()["data"]["result"]
    assert d["outcome"] == "PASS" and d["reasons"][0]["code"] == "COUNT_OK" and d["metrics"]["kind"] == "image_assess"
    d = c.get("/v1/verifier/barter_water/v1/events/paani-1/submissions/part-1/1", headers=AUTH).json()["data"]["result"]
    m = d["metrics"]
    assert m["kind"] == "recitation" and len(m["perStanza"]) == 29 and m["stanzasHeard"] == 23
    assert set(d["reasons"][0]["text"]) == {"en", "hi"} and d["model"]["version"]


# worker

def claim(body, **kw):
    raw, h = signed(body, **kw)
    return c.post("/ml/v1/jobs/claim", content=raw, headers=h)


def test_worker_needs_signature():
    assert_error(c.post("/ml/v1/jobs/claim", json={"kinds": ["recitation"]}), 401)
    assert_error(c.post("/ml/v1/jobs/claim", json={}, headers={"Authorization": "Bearer old-secret"}), 401)
    assert_error(claim({"kinds": ["recitation"]}, t=int(time.time()) - 301), 401)


def test_worker_hmac_checked_when_secret_set(monkeypatch):
    monkeypatch.setenv("ML_WORKER_SECRETS", "old,s1")
    assert claim({"kinds": ["recitation"]}).status_code == 200
    assert_error(claim({"kinds": ["recitation"]}, secret="wrong"), 401)


def test_claim_lease_and_empty():
    d = claim({"kinds": ["recitation"], "max": 1}).json()["data"]["jobs"][0]
    assert d["leaseToken"] and d["request"]["kind"] == "recitation" and d["request"]["contractVersion"] == "1"
    assert "user" not in json.dumps(d["request"]).lower()
    assert claim({"kinds": ["image_assess"]}).status_code == 204


def test_heartbeat_and_stale_lease():
    raw, h = signed({"leaseToken": EXAMPLE_LEASE})
    assert c.post(f"/ml/v1/jobs/{RECITAL_REQUEST.jobId}/heartbeat", content=raw, headers=h).status_code == 200
    raw, h = signed({"leaseToken": "lease_someoneelse"})
    assert_error(c.post(f"/ml/v1/jobs/{RECITAL_REQUEST.jobId}/heartbeat", content=raw, headers=h), 409)


def recital_result(job=RECITAL_REQUEST.jobId, status="completed"):
    out = {"jobId": job, "status": status, "model": {"id": "paani-mms-align", "version": "2"},
           "rawOutputSha256": H, "checkedAt": "2026-11-24T10:20:00Z"}
    if status == "completed":
        out["result"] = {"suggestedOutcome": "PASS", "score": 0.79,
                         "reasons": [{"code": "RECITAL_OK", "text": {"en": "23 of 29 heard"}}],
                         "metrics": {"kind": "recitation", "stanzasTotal": 29, "stanzasHeard": 23, "coverage": 0.79,
                                     "inOrder": True, "perStanza": [{"index": 1, "status": "heard"}]}}
    else:
        out["error"] = {"code": "MEDIA_EXPIRED_URL", "message": "403 from R2"}
    return out


def post_result(body, job=RECITAL_REQUEST.jobId):
    raw, h = signed(body)
    return c.post(f"/ml/v1/jobs/{job}/result", content=raw, headers=h)


def test_result_post():
    r = post_result({"leaseToken": EXAMPLE_LEASE, "result": recital_result()})
    assert r.status_code == 200 and r.json()["data"]["status"] == "done"
    r = post_result({"leaseToken": EXAMPLE_LEASE, "result": recital_result(status="retryable_error")})
    assert r.json()["data"]["status"] == "requeued"
    assert_error(post_result({"leaseToken": "lease_someoneelse", "result": recital_result()}), 409)
    assert_error(post_result({"leaseToken": EXAMPLE_LEASE, "result": recital_result(job="sub_other:ml.recitation")}), 400)


def test_old_review_outcome_is_gone():
    bad = recital_result()
    bad["status"] = "review"
    assert_error(post_result({"leaseToken": EXAMPLE_LEASE, "result": bad}), 422)


def test_sync_check_route():
    req = RECITAL_REQUEST.model_copy(update={"kind": "image_assess", "jobId": "sub_1:ml.image"}).model_dump()
    raw, h = signed(req)
    r = c.post("/v1/checks", content=raw, headers=h)
    assert r.status_code == 200 and r.json()["status"] == "completed"
    raw, h = signed(RECITAL_REQUEST.model_dump())
    assert_error(c.post("/v1/checks", content=raw, headers=h), 400)


def test_live_page():
    r = c.get("/live")
    assert r.status_code == 200 and "Test a real video" in r.text and "/trial/v1/uploads" not in r.text
    assert '"/v1/uploads"' in r.text and "/trial" in r.text and "/v1/live/events" in r.text
    assert "password" not in r.text
    assert "/live" not in app.openapi()["paths"]


def test_trial_proxy_only_forwards_known_paths():
    assert_error(c.get("/trial/api/health/../../etc"), 404)
    assert_error(c.post("/trial/api/login"), 404)
    assert_error(c.post("/trial/ml/v1/jobs/claim"), 404)
