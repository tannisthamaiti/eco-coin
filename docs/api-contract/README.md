# Eco-coin backend API contract (FastAPI)

Written 2026-11-13. This is a **contract**: Pydantic request and response models plus FastAPI route signatures for every backend endpoint that exists in the eco-coin code. Every route returns 501. The real services are still TypeScript and nothing here replaces them. Use it to read the API in Swagger, to generate clients, or as the starting point if a service is ever ported to Python.

Every route was read from the code on GitHub (`tannisthamaiti/eco-coin`). None were invented.

| Service | Runs on | Code (branch @ commit) | Contract file | OpenAPI |
|---|---|---|---|---|
| Eco-coin API (Express) | Hetzner, `https://upload.escache.org/ecocoin/api/v1` | `apps/api`: `master` @ 0991884, plus `/verifier` from `verifier-r2` @ 1345b6b | `ecocoin_api.py` | `openapi/ecocoin-api.json` |
| Verifier trial, recitation queue (Vercel functions) | `https://eco-coin-verifier-trial.vercel.app` | `apps/verifier-trial`: `verifier-r2` @ 1345b6b | `verifier_trial.py` | `openapi/verifier-trial.json` |
| Help Chat (Hono) | Hetzner, `https://upload.escache.org/ecocoin/help` | `apps/help-chat`: `help-chat` @ a8caf11 | `help_chat.py` | `openapi/help-chat.json` |

Shared files: `common.py` (response envelopes, error bodies) and `verifier_models.py` (the verifier and recitation-worker shapes, used by both the Express `/verifier` routes and the Vercel trial).

## Run it

```bash
pip install -r requirements.txt
python export_openapi.py            # regenerates openapi/*.json
uvicorn ecocoin_api:app --reload    # Swagger at http://127.0.0.1:8000/docs
uvicorn verifier_trial:app --port 8001
uvicorn help_chat:app --port 8002
```

## Endpoint inventory (70 operations)

### Eco-coin API, `/api/v1` (54)
Auth is a Bearer JWT from `/auth/signin` (7 days). In the Who column, "admin" also needs an ADMIN profile.

| Area | Method and path | Who |
|---|---|---|
| Auth | POST `/auth/signup`, `/auth/verify-otp`, `/auth/login-otp`, `/auth/signin`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/refresh-token` | public |
| Users | GET `/users/me`, POST `/users/me/create-profile` | login |
| Users | GET `/users/`, GET `/users/details/{userId}`, GET `/users/profile-applications`, PATCH `/users/profile-applications/{applicationId}/process` | admin |
| Wallets | POST `/wallets/link`, GET `/wallets/me`, GET `/wallets/me/balance`, GET `/wallets/me/transactions` | login |
| Activities (household) | GET `/activities/events/public`, GET `/activities/events/public/{eventId}`, POST `.../{eventId}/participate`, GET `/activities/tokens/my`, GET `/activities/participations/my`, GET and POST `/activities/participations/my/{participationId}/submissions`, POST `.../submissions/{threadId}/rounds`, PATCH `.../rounds/{submissionId}` | login |
| Activities (officer) | GET `/activities/`, PATCH `/activities/tokens/{submissionId}/dead`, GET `/activities/submissions/rounds/{roundId}/checks`, POST, GET, GET, PATCH and DELETE on `/activities/events[/{eventId}]`, GET `/activities/events/{eventId}/participants`, GET `/activities/events/{eventId}/submissions`, GET `/activities/participations/{participationId}/submissions`, PATCH `.../rounds/{submissionId}/review` | admin |
| Votes | GET `/votes/mechanisms` (public); POST `/votes/polls`, POST `/votes/polls/{id}/activate`, POST `/votes/polls/{id}/close` (admin); GET `/votes/polls`, GET `/votes/polls/{id}`, POST `/votes/polls/{id}/vote` (login) | mixed |
| Upload | GET `/upload/signature`, POST `/upload/video/start`, POST `/upload/video/complete`, POST `/upload/video/abort` | login |
| Verifier (verifier-r2 only) | PUT `/verifier/{template}/{version}/events/{eventId}` and POST `.../publish` (admin); GET `.../options`, POST `/verifier/{template}/{version}/submissions`, GET `.../events/{eventId}/submissions/{participationId}/{seqNum}` (login) | mixed |

### Verifier trial on Vercel (13)
Login is the `vt_session` cookie. Worker routes use `Bearer RECITATION_WORKER_SECRET`.

| Method and path | Who |
|---|---|
| GET and POST `/api/login` (`?action=logout`) | public |
| GET `/api/event` (list, or one with `?event=`), PUT `/api/event`, POST `/api/event?action=publish` | login for GET, admin for PUT and POST |
| POST `/api/upload`, POST `/api/video-upload?action=start\|complete\|abort` | login |
| POST `/api/submit`, GET `/api/status` | login |
| POST `/api/help-report` | admin |
| GET `/api/health` | public |
| POST `/api/v1/recitations/worker/claim`, POST `/api/v1/recitations/worker/{id}/result` (Vercel rewrites these to `/api/recitation-worker`) | Hetzner worker |

The trial also rewrites `/api/help/chat` to the Help Chat backend below, so it isn't listed twice.

### Help Chat on Hetzner (3)
| Method and path | Who |
|---|---|
| GET `/api/help/health` | public |
| POST `/api/help/chat` | public, 30 per hour per IP, optional Bearer JWT |
| POST `/api/help/report` | `X-Report-Secret` header (server to server) |

## Left out on purpose
- **Branch `recitation-check`, Express `/api/v1/recitations/*`**: `start`, `mine`, `{id}`, `{id}/submit`, `admin/queue`, `admin/{id}/review`, `worker/claim` and `worker/{id}/result`. These are the old stanza-by-stanza design. The recitation queue moved to the Vercel trial on 2026-10-17, and these routes were never deployed. Only the two worker routes survive, now on Vercel, and they're in `verifier_trial.py`.
- **The recitation worker** (`apps/recitation-worker`) is a client and serves no HTTP routes.
- **Express `GET /`** only returns a hello message.

## Things to know
- **Validation status codes differ.** FastAPI answers bad input with 422. The Express API and the trial answer 400 with `{ message }`. The models declare the real error bodies (`ApiErrorBody`, `MessageError`, `HelpError`), but a Python port would need a handler that maps 422 to 400 to stay compatible.
- **There are two envelopes in the Express API.** Auth, users and wallets wrap replies in `{ statusCode, success, message, data }`. Activities, votes, upload and verifier use `{ success, data }`, and paginated lists add `meta` at the top level. The models follow each route.
- **JSON columns stay open.** `creationData`, `eligibilityRules`, `participationData` and round `data` are driven by each activity's JSON Schema, so they are typed as free-form objects.
- **The Express API's database is still the stopped Supabase project.** Per the project notes, the move to Cloudflare D1 hasn't happened, so the DB-backed routes above describe the code, not a working service right now.
- **A code comment in `verifier.routes.ts` is out of date.** It lists the status route as `/submissions/:participationId/:seqNum`. The real route includes `/events/:eventId/`, and the contract uses the real one.
- **No officer-decision route exists yet for UNCERTAIN recitations** in the trial code. The officer decision has no API, so it isn't in this contract.

## Check APIs: photo, video, recital and resubmission (18 operations)

`check_apis.py` builds one app from just these routes, reusing the same models. Run `python check_apis.py` to write `openapi/check-apis.json`. Each operation names its own server and has an `x-checked-by` field saying whether Cerebras, the Hetzner worker or nothing does the checking. The tags are Photo check, Video check, Recital check and Resubmission, and a route can carry more than one.

| Check | Eco-coin API (Hetzner) | Vercel trial | Checked by |
|---|---|---|---|
| Photo | GET `/upload/signature`, POST `.../rounds`, GET `/activities/submissions/rounds/{roundId}/checks`, POST and GET on `/verifier/...` | POST `/api/upload`, POST `/api/submit`, GET `/api/status` | Cerebras |
| Video | POST `/upload/video/start`, `/complete` and `/abort`, POST `.../rounds` (media.video plus frames), `/verifier/...` with frames | POST `/api/video-upload`, POST `/api/submit`, GET `/api/status` | Cerebras for the frames |
| Recital | the same video upload, plus `/verifier/...` submit and status with a `check: "recitation"` option | POST `/api/video-upload`, POST `/api/submit`, GET `/api/status`, POST `/api/v1/recitations/worker/claim`, POST `/api/v1/recitations/worker/{id}/result` | Hetzner CPU worker, not Cerebras |
| Resubmission | PATCH `.../rounds/{submissionId}` (edit a PENDING round); `/verifier/...` submit (the same body returns the stored result, a new attempt uses the next seqNum) | POST `/api/submit`, GET `/api/status` (re-runs a stalled check) | n/a |

The Help Chat routes (`/api/help/chat`, `/api/help/report` and the trial's `/api/help-report`) are also in `check_apis.py`, under their own tag, because they call Cerebras too.

Two gaps showed up while doing this:
- **Editing a PENDING round** (PATCH) doesn't re-run the photo or video checks, so the officer still sees the findings for the old photo.
- **An UNCERTAIN recital** has no API for an officer's decision.
