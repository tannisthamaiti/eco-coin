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

def upload(name: str, mime: str, data: bytes, **kw):
    return c.post("/v1/uploads", files={"file": (name, data, mime)}, **kw)


def test_photo_upload_is_just_the_file():
    data = b"\xff\xd8" + b"x" * 1000
    r = upload("tree.jpg", "image/jpeg", data, headers=AUTH)
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["kind"] == "photo" and d["status"] == "ready" and d["mime"] == "image/jpeg"
    assert d["bytes"] == len(data) and d["sha256"] == hashlib.sha256(data).hexdigest()


def test_video_upload_is_just_the_file():
    d = upload("paani.mp4", "video/mp4", b"v" * (6 * MB)).json()["data"]
    assert d["kind"] == "video" and d["bytes"] == 6 * MB


def test_upload_form_has_only_a_file_field():
    schema = app.openapi()["paths"]["/v1/uploads"]["post"]["requestBody"]["content"]
    assert list(schema) == ["multipart/form-data"]
    ref = schema["multipart/form-data"]["schema"]["$ref"].split("/")[-1]
    assert list(app.openapi()["components"]["schemas"][ref]["properties"]) == ["file"]
    assert c.post("/v1/uploads", json={"kind": "photo", "mime": "image/jpeg", "bytes": 1, "sha256": H}).status_code == 422


@pytest.mark.parametrize("name,mime,size", [
    ("a.svg", "image/svg+xml", 100),
    ("a.heic", "image/heic", 100),
    ("a.jpg", "image/jpeg", 5 * MB + 1),
    ("a.jpg", "image/jpeg", 0),
])
def test_upload_limits(name, mime, size):
    assert_error(upload(name, mime, b"x" * size, headers=AUTH), 400)


def test_no_login_needed_on_v1():
    assert upload("a.png", "image/png", b"x").status_code == 201
    for path, ops in app.openapi()["paths"].items():
        if path.startswith("/v1/verifier") or path.startswith("/v1/uploads"):
            for op in ops.values():
                assert "401" not in op["responses"], path


def test_upload_status():
    d = c.get(f"/v1/uploads/{UP}").json()["data"]
    assert d["status"] == "ready" and "missingParts" not in d


def test_presign_then_complete():
    r = c.post("/v1/uploads/presign", data={"mime": "video/mp4"})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["method"] == "PUT" and d["headers"] == {"Content-Type": "video/mp4"} and d["maxBytes"] == 200 * MB
    assert d["url"].endswith(".mp4?X-Amz-Signature=...") and d["status"] == "pending"
    assert c.post(f"/v1/uploads/{d['uploadId']}/complete").json()["data"]["status"] == "ready"
    assert_error(c.post("/v1/uploads/presign", data={"mime": "image/heic"}), 400)
    assert_error(c.post("/v1/uploads/presign", data={}), 422)
    ref = app.openapi()["paths"]["/v1/uploads/presign"]["post"]["requestBody"]["content"]
    assert "application/x-www-form-urlencoded" in ref or "multipart/form-data" in ref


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
    assert "upload.escache.org/ecocoin/uploads/v1/uploads" in r.text and "/trial" in r.text and "/v1/live/events" in r.text
    assert "password" not in r.text
    assert "/live" not in app.openapi()["paths"]


def test_trial_proxy_only_forwards_known_paths():
    assert_error(c.get("/trial/api/health/../../etc"), 404)
    assert_error(c.post("/trial/api/login"), 404)
    assert_error(c.post("/trial/ml/v1/jobs/claim"), 404)
