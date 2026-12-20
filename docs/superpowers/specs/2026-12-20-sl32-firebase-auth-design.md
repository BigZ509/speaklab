# SL-32 Firebase authentication design

## Intent

Require a signed-in SpeakLab user before the `/transcribe` backend accepts audio. This closes the unauthenticated upload/transcription gap tracked by #32 while keeping the mobile request and backend verification on the same Firebase identity contract.

## Goals

- Mobile sends the current Firebase ID token in `Authorization: Bearer <token>`.
- Backend verifies the token with Firebase Admin before Multer reads the multipart audio body.
- Missing or invalid tokens receive a generic `401` response; authenticated transcription keeps the current response contract.
- Automated tests cover missing, invalid, and valid tokens and prove rejected requests do not reach OpenAI.
- Update mobile/API integration documentation with the required header and error behavior.

## Non-goals

- Change authentication providers, user account flows, or the `/sessions` API.
- Add recording ownership checks; this route does not persist or address user-owned recording objects.
- Redesign errors unrelated to authentication, upload constraints, or logging.
- Deploy Railway or make provider-side billing, credential, or infrastructure changes.

## Constraints and anti-goals

- Never trust client-supplied user IDs or decode JWT claims without cryptographic verification.
- Never put Firebase Admin credentials in source control, mobile configuration, logs, or API responses.
- Auth middleware must run before Multer so unauthenticated requests do not allocate upload memory or reach OpenAI.
- Keep the existing successful `{ text, words }` response contract.
- Coordinate the mobile header change and backend verifier as one contract; avoid a window where production clients or servers reject each other.

## Approaches considered

1. **Firebase ID token + Firebase Admin verification (chosen).** Uses the Firebase Auth session the app already has, verifies signatures/expiry/audience server-side, and gives the API a clear authenticated identity. Requires the matching Firebase project ID in the backend environment.
2. **Trust a token decoded by the mobile client or accept a client user ID.** Rejected because it does not authenticate the caller and permits spoofed identity.
3. **Add a separate API key or gateway authentication layer.** Rejected because it introduces a second client secret or infrastructure change and does not use the Firebase identity the app already maintains.

## Design

The mobile transcription service reads `auth.currentUser`, obtains an ID token using Firebase's client SDK, and sends it as a Bearer header. If there is no signed-in user, the mobile service stops before upload and reports an authentication-required error.

The backend initializes Firebase Admin with server-only `FIREBASE_PROJECT_ID` and verifies the Bearer token in middleware registered before the upload middleware. The project ID must match the mobile app's `EXPO_PUBLIC_FIREBASE_PROJECT_ID`. Verification uses Firebase Admin's normal `verifyIdToken(token)` call with revocation checking disabled; this verifies signature, audience, and expiry without a service-account private key. The verified UID is available as `req.auth.uid`, but no ownership check is added until the route stores user-owned resources. Missing and invalid credentials both return the same generic `401` JSON error. The route logs only a generic unauthenticated failure category, never the token, decoded claims, or Firebase error details.

Tests use an injected/stubbed verifier at the verification boundary while exercising the real Express middleware order and handler path. They assert missing and invalid tokens return 401 without invoking Multer/OpenAI work, and a valid token reaches the transcription stub and returns the existing response shape. No real Firebase credentials or production audio are used in tests.

## Builder decisions

- Use Firebase Admin's supported ID-token verification, not custom JWT parsing.
- Use `401` for both missing and invalid credentials to avoid exposing token-validation details.
- Keep auth ahead of upload parsing, and preserve the current success payload.
- Production rollout requires configuring `FIREBASE_PROJECT_ID` in the deployment environment before deploying the backend; this implementation does not alter Railway settings. Ship the mobile header first, then configure the backend project ID, then deploy the backend and smoke-test authenticated and unauthenticated requests. The backend must not be merged/deployed before its required setting exists.
