# Eco-coin check APIs, contract v1

A FastAPI contract for the photo, video and recital checks, aligned with the ML Verifier Contract (2026-11-18). Every route returns example data so Swagger's "Try it out" shows each reply, while limits, lease rules and the worker signature are checked for real so error replies can be tried too. Nothing here is the running service; the verifier itself is TypeScript on Vercel (branch `verifier-r2`) and the speech-to-text worker runs on Hetzner, CPU only.

```bash
pip install -r requirements.txt -r requirements-dev.txt
uvicorn app:app --reload     # Swagger at http://127.0.0.1:8000/docs
pytest                       # 29 contract tests
bash deploy.sh               # Vercel (FastAPI zero-config)
```

`openapi.json` is the exported spec for the ML team; regenerate it with
`python -c "import json; from app import app; json.dump(app.openapi(), open('openapi.json','w'), ensure_ascii=False, indent=2)"`.

## What changed from the previous contract

| Before | v1 |
|---|---|
| `/api/v1/verifier/...` | `/v1/verifier/...` (worker routes under `/ml/v1/`) |
| `GET /upload/signature` returns `publicUrl`, key has the user id | `POST /v1/uploads` takes `multipart/form-data` with one field, `file`. The server reads the type, size and sha256 from the file itself and returns a ready `uploadId`; it picks the key (`evidence/sha256/...`) |
| `POST /upload/video/start`, `complete`, `abort` | The video is one `POST /v1/uploads` too. Or presigned: `POST /v1/uploads/presign` (form field `mime`) gives a signed R2 PUT URL, then `POST /v1/uploads/{id}/complete` checks the size and computes the sha256. `GET /v1/uploads/{id}` gives the status |
| Photo `ext` could be jpg, png, webp or heic; video up to 200 MB | Photos `image/jpeg`, `image/png`, `image/webp` up to 5 MB (no SVG, GIF, BMP, TIFF, HEIC); video up to 200 MB. The server computes the sha256 |
| Submission `photoUrls`, `videoUrl`, `media` | `photoUploadIds` (1 to 3) or `videoUploadId`. URL fields are rejected. Still 202, and idempotent on `participationId` + `seqNum` |
| Verdict `{result, score, reasons[str], count, findings, model: str}` | Result envelope `{outcome, score, reasons[{code, text{en, hi}}], metrics, flags, model{id, version}, rawOutputSha256, checkedAt}`. `metrics.kind` is `image_assess`, `video_assess` or `recitation`; a recital has 29 `perStanza` entries (heard, weak, missed) |
| No request shape for ML | `CheckRequest`: `jobId`, pinned `model{id, version}`, `deadline`, `evidence[]` with signed links and hashes, `task` (option, creator notes, expectations, recital text id) as data only, last 3 approved rounds as `history`. No user id, name or GPS |
| — | `POST /v1/checks`: synchronous photo and frame check served by ML, 60 s |
| `POST /recitations/worker/claim` with a static bearer | `POST /ml/v1/jobs/claim` returns jobs with a 30-min lease (204 when empty) |
| — | `POST /ml/v1/jobs/{jobId}/heartbeat` every 5 min; 409 when the lease is stale |
| `POST /recitations/worker/{id}/result` with `passed, failed, review, retry` | `POST /ml/v1/jobs/{jobId}/result` with a `CheckResult` (`completed`, `retryable_error`, `permanent_error`). First write wins, same result again is 200, a different one 409. `review` is gone and maps to UNCERTAIN |
| `Authorization: Bearer <RECITATION_WORKER_SECRET>` | `X-Tapatap-Signature: t=<unix>,v1=<HMAC-SHA256(secret, t + "." + body)>`, 300 s skew, two secrets during rotation (`ML_WORKER_SECRETS`) |
| Errors described in prose, only 422 declared | `{statusCode, success: false, message}` declared for 400, 401, 404, 409 and 422, and returned for validation errors too |

## Left as it was

- The admin event routes (save, publish, options) only moved to `/v1`. The contract proposes dropping them and renaming `description` to `creatorNotes` (conflicts 1 and 4); that needs a decision first. In the ML request the option's description is already sent as `task.option.creatorNotes`, as data.
- Thresholds stay on our side: recital PASS needs coverage ≥ 0.70 and in order, FAIL is below 0.40, anything else is UNCERTAIN. ML's `suggestedOutcome` is logged only.
- Audio-only recitals (question Q1 for the ML team) are not in v1 yet.

## Test a real video (/live)

`/live` runs the v1 flow for real against the live verifier trial, with no login (the verifier runs it as its shared "demo" user with hourly limits): pick an event and its Paani (recitation) option, choose an mp4, and the page sends the file to `POST /v1/uploads` on the Hetzner upload service (https://upload.escache.org/ecocoin/uploads/v1/uploads), submits with the upload id and polls the status until the Hetzner worker's result arrives, with the 29-stanza strip. Requests to `/trial/*` are forwarded to the trial (vercel.json at the edge, with a FastAPI fallback in `app.py`).

## Upload size

Vercel functions take request bodies up to 4.5 MB, so the real upload routes (`POST /v1/uploads`, `/v1/uploads/presign`, `/v1/uploads/{id}/complete`) run on Hetzner under https://upload.escache.org/ecocoin/uploads (pm2 `ecocoin-uploads`, source `apps/upload-service` on branch `recital-worker-v1`). It streams the file to R2 and writes the same upload record the verifier trial reads at submit time. A presigned PUT from a browser needs the R2 bucket's CORS rule to allow that site; phones need nothing. On eco-coin-contract.vercel.app, "Try it out" on this route works only for files under 4.5 MB; locally (`uvicorn`) the full limits apply.
