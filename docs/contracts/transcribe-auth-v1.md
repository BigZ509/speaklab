# Authenticated transcription contract v1 (SL-32)

Status: **implemented on `feat/sl-32-auth` in both repositories; not deployed.**
Issue: [#32](https://github.com/BigZ509/speaklab/issues/32).
Design: `docs/superpowers/specs/2026-12-20-sl32-firebase-auth-design.md`.

## Request

`POST https://speaklab-backend-production.up.railway.app/transcribe`

| Part | Value |
|---|---|
| `Authorization` header | `Bearer <Firebase ID token>`, from `auth.currentUser.getIdToken()` |
| Body | `multipart/form-data`, audio file in field `audio`, filename `recording.m4a` |
| `Content-Type` header | Set by `fetch` (includes the multipart boundary); the app does not set it |

The app never sends a user ID. The backend takes identity only from the
verified token.

## Responses

| Case | Status | Body |
|---|---|---|
| Missing, malformed, invalid, expired or wrong-project token | `401` | `{ "error": "Authentication required" }` |
| Authenticated, no `audio` file | `400` | `No audio file uploaded` (text) |
| Success | `200` | `{ "text": string, "words": [{ "word": string, "start": number, "end": number }] }` — unchanged |
| Upstream transcription failure | `500` | `{ "error": "Transcription failed" }` |

All 401 causes share one body so callers cannot learn why a token failed.

## Mobile behavior (`services/transcription-services.ts`)

The token is obtained before the recording is read or any request is made.

| Condition | Upload attempted | Message shown |
|---|---|---|
| No signed-in user | no | "Please sign in to submit your recording." |
| `getIdToken()` fails (network, refresh) or returns empty | no | "We couldn't confirm your sign-in. Check your connection, or sign in again and retry." |
| Server returns `401` | yes | "Your session has expired. Please sign in again and retry." |
| Other HTTP failure | yes | "Transcription failed (HTTP <status>). Please try again." (unchanged) |

Firebase error details are never shown. The existing submission error state in
`hooks/use-audio-recording.ts` displays these messages and allows retry.

## Backend configuration

| Variable | Purpose |
|---|---|
| `FIREBASE_PROJECT_ID` | Required. Must equal the mobile `EXPO_PUBLIC_FIREBASE_PROJECT_ID`. Not a secret; no service-account key is used. Startup fails closed if missing or invalid. |
| `CORS_ALLOWED_ORIGINS` | Optional comma-separated exact origins for the Expo web build. The `Authorization` header makes browser requests preflighted, so web transcription needs this. Native builds do not. |

Verification uses Firebase Admin `verifyIdToken(token, false)` (signature,
issuer, audience, expiry). Revocation is not checked: a revoked session keeps
working until its ID token expires (at most one hour).

## Rollout

1. Ship the mobile build that sends the Bearer header. The current production
   backend ignores it, so nothing breaks.
2. Configure `FIREBASE_PROJECT_ID` (and `CORS_ALLOWED_ORIGINS` for web) in
   Railway. Not done by this change.
3. Merge and deploy the backend. Railway has auto-deployed backend `main`
   before; do not merge until step 2 is done.
4. Smoke test: no token returns `401`; a signed-in app gets `200` and a
   transcript.

Clients still on a build without the header get `401` after step 3.
