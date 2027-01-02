# SpeakLab Transcription API Contract v1.0

**GitHub issue:** [#9](https://github.com/BigZ509/speaklab/issues/9)
**Version identifier:** `transcribe-v1.0`
**Status:** Implemented in mobile `main` and backend `main`; Railway deployment and live behavior are unconfirmed.
**Last reviewed:** December 20, 2026

This contract describes the code merged to the two repositories. It does not
claim that the production Railway service has deployed those commits. The
earlier Railway observations below are historical evidence from before auth
and upload validation were merged.

## Endpoint

`POST https://speaklab-backend-production.up.railway.app/transcribe`

The backend repository is `BigZ509/speaklab-backend`. The success response
remains `{ "text": string, "words": [...] }`.

## Request

| Item | Requirement |
|---|---|
| `Authorization` | `Bearer <Firebase ID token>` from the signed-in mobile user's `getIdToken()` |
| Body | `multipart/form-data` with exactly one file in the `audio` field and no extra fields |
| Maximum audio size | 25,000,000 bytes; exactly the limit is accepted |
| Supported containers | MP4/M4A and WebM; the backend checks container bytes and matching MIME alias |

The mobile client names the part `recording.m4a`. The backend determines the
container from the bytes and uses a matching name and MIME type for the OpenAI
request, so WebM data is sent as `recording.webm` / `audio/webm` regardless of
the client filename. See the merged mobile contract at
[`docs/contracts/transcribe-auth-v1.md`](../contracts/transcribe-auth-v1.md)
for MIME aliases and client error messages.

The app sends no user ID. The backend accepts identity only from the verified
Firebase token and retains only its UID on the request. This route does not
save a user-owned recording or transcript.

For browser clients, the `Authorization` header triggers CORS preflight.
`CORS_ALLOWED_ORIGINS` must list the exact browser origin. Native clients do
not use CORS.

## Responses

| Status | Meaning | JSON body |
|---|---|---|
| `200` | Transcription succeeded | `{ "text": string, "words": [{ "word": string, "start": number, "end": number }] }` |
| `400` | Missing, empty, malformed, unsupported, or mismatched audio upload | `{ "error": "Invalid audio upload" }` |
| `401` | Missing, malformed, invalid, expired, or wrong-project Firebase token | `{ "error": "Authentication required" }` |
| `413` | Audio exceeds 25,000,000 bytes | `{ "error": "Audio upload exceeds 25 MB limit" }` |
| `500` | OpenAI transcription request failed | `{ "error": "Transcription failed" }` |

Authentication runs before multipart parsing. Therefore an unauthenticated
request returns 401 even when it has no audio; it does not prove the missing
audio response. Auth failures share one generic body and do not reveal token
validation details.

## Fixtures

The sanitized JSON examples in [`fixtures/`](fixtures/) are contract fixtures.
They contain no user recordings or credentials. Success and upstream failure
responses were exercised against the local backend with injected Firebase and
OpenAI stubs; they were not captured from Railway.

## Authentication and configuration

The backend verifies Firebase ID tokens with Firebase Admin. The required
`FIREBASE_PROJECT_ID` must match the mobile
`EXPO_PUBLIC_FIREBASE_PROJECT_ID`. Token revocation checks are disabled, so a
revoked session can remain usable until the token expires (up to one hour).
The OpenAI credential stays in the backend environment as `OPENAI_API_KEY`.

The backend's merged [`.env.example`](https://github.com/BigZ509/speaklab-backend/blob/main/.env.example)
contains blank credential/configuration entries and a local `PORT=3000`
default; it contains no credentials. `FIREBASE_PROJECT_ID` is configuration,
not a secret. `CORS_ALLOWED_ORIGINS` is optional for native-only deployments.

## Storage and logging boundaries

Multer holds the upload in process memory while the request runs. The handler
sends it to OpenAI and returns the transcript. The inspected route has no
database or disk write for the upload or transcript. Memory-only handling does
not establish provider-side retention or deletion.

The merged backend logs request ID, byte count, detected MIME type, duration,
HTTP status, a fixed failure category, and numeric upstream status when
available. It does not log the filename, audio bytes, transcript, word timings,
token, claims, or raw upstream error. Railway log retention and access remain
unconfirmed; the backend's [`docs/data-retention.md`](https://github.com/BigZ509/speaklab-backend/blob/main/docs/data-retention.md)
records the evidence and open questions.

Sanitized output from a synthetic request with an injected upstream 503:

```jsonl
{"event":"transcription.started","requestId":"<request-id>","fileSizeBytes":43,"mimeType":"audio/mp4"}
{"event":"transcription.failed","requestId":"<request-id>","durationMs":0,"status":500,"failureCategory":"upstream_transcription_error","upstreamStatus":503}
```

## Verification evidence

| Check | Evidence | Result |
|---|---|---|
| Auth, upload validation, CORS and transcription route behavior | Backend `npm test`, merged backend tree `0d3e751` | Passed; includes valid-token success, missing/malformed/invalid-token 401s, bad upload 400s, and size boundary checks |
| Successful and failed upstream response shapes | Local route with injected OpenAI stub and synthetic fixture bytes | Passed; 200 returns `{text, words}`, thrown upstream error returns generic JSON 500 |
| Mobile request/header and response parsing | Mobile `node --test scripts/*.test.cjs` | Passed |
| Mobile type and lint checks | `npx tsc --noEmit`; `npm run lint` | Passed |
| Live Railway missing-audio check | Historical request before auth/upload changes | Returned 400 then; does not describe the merged contract |
| Live Railway success, auth and transient failure | Not run against current deployment | Production deployment is unconfirmed and live test access is unavailable |

Run the repository checks from the mobile root with:

```sh
node --test scripts/*.test.cjs
npx tsc --noEmit
npm run lint
```

Run the backend route and middleware suite from the backend root with:

```sh
npm test
```

## Open operational questions

- Confirm the Railway service is running the merged backend `main` commit and
  has `FIREBASE_PROJECT_ID` configured before treating production as compliant.
- Recheck Railway log access and retention when workspace access is available.
- OpenAI project-specific retention settings and device-specific MIME values
  remain external configuration/evidence questions; this contract does not
  infer them from code.

Related work: #32 authentication, #33 sensitive logging, #34 upload
validation, and #35 retention documentation. The code changes for #32–#34 are
merged; #35 documents the known and unconfirmed retention details.
