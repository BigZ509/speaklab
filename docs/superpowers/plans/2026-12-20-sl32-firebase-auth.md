# SL-32 Firebase Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require a verified Firebase user for transcription uploads while keeping the mobile and backend authentication contract aligned.

**Architecture:** The mobile transcription service gets an ID token from the existing Firebase Auth user and sends it in `Authorization: Bearer`. The backend verifies it with Firebase Admin in middleware registered before Multer, returns a generic 401 on missing or invalid credentials, and preserves the current successful response.

**Tech Stack:** Expo/React Native, Firebase client Auth SDK, Express 5, Multer 2, Firebase Admin SDK, Node built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-20-sl32-firebase-auth-design.md`

## Authorization

- The user explicitly approved the #32 Firebase auth changes in this conversation on 2026-12-20 after the auth design proposal. This approval authorizes the cross-team backend API/auth change despite the current-week scope recorded in `docs/planning/MOBILE_WEEKLY_PROGRESS.md`.
- Work is limited to issue #32's authenticated `/transcribe` contract. Railway settings and deployment are not changed.

## Global Constraints

- Never trust client-supplied user IDs or decode JWT claims without cryptographic verification.
- Never put Firebase Admin credentials in source control, mobile configuration, logs, or API responses.
- Auth middleware must run before Multer so unauthenticated requests do not parse or buffer multipart audio and do not reach OpenAI.
- Keep the existing successful `{ text, words }` response contract.
- Do not deploy Railway or make provider-side billing, credential, or infrastructure changes.

## Review Focus

- No signed-in mobile user: reject before any `fetch`, including reading web `blob:` URLs; test this.
- Missing/malformed Authorization: generic 401, verifier and Multer are not called; test these with multipart audio and counters.
- Invalid token: generic 401, no Multer/OpenAI; test verifier rejection.
- Valid token: verify exact token, retain only `req.auth = { uid }`, preserve transcript payload; test middleware and route.
- Admin project ID absent/mismatched: fail closed with safe configuration diagnostics; test missing value and ensure a sentinel is not exposed.
- Token refresh/network rejection and API 401: return user-safe sign-in messaging; test both.
- Browser request with Authorization: ensure configured CORS permits the supported app origin and Authorization header; test OPTIONS preflight.

---

### Task 0: Prepare isolated repository worktrees

**Files:**
- Worktree: `/Users/bigz/.t3/worktrees/speaklab/feat-sl-32-auth`
- Worktree: `/Users/bigz/.t3/worktrees/speaklab-backend/feat-sl-32-auth`

- [ ] **Step 1: Create both worktrees** on branch `feat/sl-32-auth`, based on each repo's `origin/main`, leaving the existing mobile and backend checkouts untouched.
- [ ] **Step 2: Copy the approved design and plan docs** into the mobile worktree; make no changes to unrelated local work.
- [ ] **Step 3: Install locked dependencies** with `npm ci` in both worktrees.
- [ ] **Step 4: Run baseline checks**: backend `npm test`; mobile `node --test scripts/*.test.cjs`, `npx tsc --noEmit`, and `npm run lint`. Record pre-existing failures before changing code.

### Task 1: Backend Firebase verification and route testability

**Files:**
- Create: `/Users/bigz/.t3/worktrees/speaklab-backend/feat-sl-32-auth/firebase-auth.js`
- Modify: `/Users/bigz/.t3/worktrees/speaklab-backend/feat-sl-32-auth/index.js`
- Modify: backend package manifest and lockfile
- Modify: `/Users/bigz/.t3/worktrees/speaklab-backend/feat-sl-32-auth/test/transcribe-logging.test.js`
- Create: `/Users/bigz/.t3/worktrees/speaklab-backend/feat-sl-32-auth/test/transcribe-auth.test.js`

**Interfaces:**
- `createFirebaseAuthMiddleware(verifyIdToken)` returns Express middleware. It accepts only `/^Bearer\s+(\S+)$/i`, calls `verifyIdToken` with the exact captured token, sets `req.auth = { uid: decoded.uid }`, and calls `next()`. Missing/malformed/rejected tokens return `401` and `{ error: "Authentication required" }`.
- Production Admin initializes with only `FIREBASE_PROJECT_ID` and `initializeApp({ projectId })`; token verification uses `verifyIdToken(token)` with revocation checking explicitly disabled. This uses Firebase's public certificate verification and does not require a private service-account key. The project ID must match the mobile `EXPO_PUBLIC_FIREBASE_PROJECT_ID`.
- Export `createApp({ openai, verifyIdToken })` from `index.js`; call `listen` only under `require.main === module`. Route order is `authMiddleware`, `upload.single('audio')`, then handler.
- Safe 401 logs use only request ID, status, and `failureCategory: 'unauthenticated'`; no token, decoded claims, or Firebase error message is logged.

- [ ] **Step 1: Refactor the route test seam** to `createApp({ openai, verifyIdToken })` and guarded `app.listen`; verify the existing logging test remains green with an injected verifier and `Authorization: Bearer test-token`.
- [ ] **Step 2: Add failing auth tests** for missing header, malformed `Basic x`, empty `Bearer`, invalid verifier result, and valid token. Send multipart audio for rejected requests and assert verifier/Multer/OpenAI call counts and order; directly exercise the exported middleware to assert exact token and `req.auth.uid`.
- [ ] **Step 3: Run `npm test`** and verify the new auth assertions fail before middleware exists.
- [ ] **Step 4: Add `firebase-admin` and implement environment validation plus injected middleware.** Missing `FIREBASE_PROJECT_ID` must fail initialization with a safe error; do not log values. Use only project ID and document that revocation checks are disabled.
- [ ] **Step 5: Run `npm test`** and verify auth, route contract, and logging privacy tests pass.
- [ ] **Step 6: Add a configuration privacy test** using a sentinel invalid value and assert it does not appear in thrown errors or logs; verify missing project ID fails closed.
- [ ] **Step 7: Run backend `npm test`** and verify all tests pass.

### Task 2: Mobile Bearer token attachment and safe errors

**Files:**
- Modify: `services/transcription-services.ts`
- Modify: `scripts/submission.test.cjs`

**Interfaces:**
- `transcribeAudio(recordingAudio: string): Promise<TranscriptResults>` remains unchanged for callers.
- Import existing auth from `@/firebase/config`, require `auth.currentUser`, and call `getIdToken()` before any blob or upload fetch. Send `Authorization: Bearer ${token}` with the current multipart body.
- A missing user or token-refresh failure throws a stable user-safe sign-in message. A server 401 throws a sign-in-again message; other HTTP errors keep the status-based retry message.

- [ ] **Step 1: Extend `scripts/submission.test.cjs` loader dependencies** for every existing service load with `@/firebase/config` and a default current user/token.
- [ ] **Step 2: Add failing tests** that assert the exact Authorization header, no-user rejection before any fetch, token-refresh failure gets a safe message, and HTTP 401 gets sign-in-again copy.
- [ ] **Step 3: Run `node --test scripts/submission.test.cjs`** and verify the new assertions fail before the service change.
- [ ] **Step 4: Update `transcription-services.ts`** to obtain token before any fetch, attach the header, and map auth failures safely while preserving transcript validation.
- [ ] **Step 5: Run `node --test scripts/submission.test.cjs`** and verify all focused tests pass.

### Task 3: CORS and shared API contract documentation

**Files:**
- Modify/create: backend `README.md` or `.env.example` (placeholder only)
- Create: mobile `docs/contracts/transcribe-auth-v1.md`
- Modify: mobile `docs/planning/MOBILE_WEEKLY_PROGRESS.md`
- Modify: backend CORS configuration/tests if browser support is present

**Interfaces:**
- Document `POST /transcribe`, Bearer token requirement, generic 401 behavior, unchanged success payload, backend `FIREBASE_PROJECT_ID` requirement, matching mobile project ID, and revocation-check behavior.
- Do not include credential values or change Railway settings.
- If mobile web is a supported target, configure allowed origin(s) through a documented server environment setting, allow `Authorization` and `Content-Type`, and answer preflight. If web transcription is not supported, record the evidence and keep mobile native flow as the supported scope.
- Record test evidence only after commands run; state that live Railway validation is pending.

- [ ] **Step 1: Confirm whether the mobile web target is supported for transcription** from existing project config/docs; record evidence.
- [ ] **Step 2: If web is supported, add CORS preflight handling** for the configured app origin and `Authorization`/`Content-Type`, and add an OPTIONS test.
- [ ] **Step 3: Document the API request/response and backend environment contract** with placeholder token only.
- [ ] **Step 4: Record verified commands and results** in the weekly progress file and state live deployment validation remains pending.

### Task 4: Rollout and integrated verification

**Files:**
- Verify both worktrees; no additional source changes expected.

- [ ] **Step 1: Record the safe rollout sequence for the Technical Lead:** ship a mobile build that sends Bearer tokens first (old backend ignores the header), configure the Railway project ID, then merge/deploy backend, then smoke-test 401 without token and 200 with token. Do not merge the backend before its required configuration exists.
- [ ] **Step 2: Determine and record whether backend `main` automatically deploys to Railway** from available repo/provider configuration; do not change Railway or merge.
- [ ] **Step 3: Run backend `npm test`** in its worktree; expect all tests to pass.
- [ ] **Step 4: Run mobile `node --test scripts/*.test.cjs`, `npx tsc --noEmit`, and `npm run lint`** in its worktree; expect all to pass.
- [ ] **Step 5: Inspect both diffs** for token logging, middleware order, CORS, secret leaks, and unchanged success contract.
- [ ] **Step 6: Commit and push both branches**; report branch names, SHAs, tests, and pending deployment/configuration steps.
