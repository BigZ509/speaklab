# Mobile Weekly Progress

## Engine advice checks, #54 #60 #62 #63 (in progress) — 2026-12-30

- **Follow the advice, then pass (#63):** made-up answers that do exactly what each
  of the 40 fixes and drills asks. With AI off, the engine confirmed 14 of 40
  before this change and 33 of 40 after. The other 7 are endings our rules cannot
  read; with those sentences labeled by hand, all 40 pass. This shows the advice
  and the checks agree. It says nothing yet about real people.
- Causes fixed: an answer that opened with its result was not recognized, a result
  could not count as well placed in an answer under 45 seconds, "my part was" was
  not the speaker's own step, and a one-line retry had no pace to compare with.
- **AI rewording (#62):** the check now also rejects a moved "not", swapped people or
  numbers, a dropped "nearly", and a question turned into a claim. It accepts
  "cannot" for "can't". `buildRewriteRequest()` and `applyRewrite()` connect it to
  coaching. No AI is called, so the share of good rewordings it accepts is unknown.
- **Contract (#54):** `toCoachingResponse()`, a JSON Schema and fixtures. A draft until
  Ralph agrees; open questions are in `docs/contracts/interview-coaching-v1.md`.
- **Model comparison (#60):** a blind `compare` command, tested on made-up labels. No
  model has been compared. A draft consent note for #58 has blanks to fill in.
- 274 Node tests, the type check and lint pass. No screens changed.

## Engine coaching, #62 — 2026-12-29

- Chooses one focus per answer: a fix, a strength, or a question when the engine is
  not sure. The biggest sure problem goes first, then another gets a turn.
- 60 fix, strength and question patterns written by hand, filled with the
  person's own words. Two notes on a problem, then drills. Tests cover ten
  sessions in a row with no repeated wording for the three common problems and a
  good answer.
- Remembers pattern names only, never what was said. Notices when an earlier
  problem is fixed, only when there is proof in the new answer.
- AI may reword a line only if it keeps the quote, numbers and meaning; otherwise
  the engine's line is used. No AI is connected.
- "Answers the question" and "specific story" always report unsure: nothing
  measures them yet. All wording needs testing with real people (#28).

## Engine detectors, #61 — 2026-12-29

- Four detectors: no result, buried result, steps told only as "we", and a rushed
  result. Each returns word positions, severity, high or low confidence with a
  reason, and the numbers behind it. Only high-confidence findings may lead.
- They run on behavioral questions of 20 words or more. A result at the end is
  normal; "buried" needs an answer of 45 seconds or more with one quick line in
  the last quarter. All limits are starting points until #58 and #63.
- Rushing compares the result with the rest of the same answer, by words and by
  letters, so short words or a naturally fast speaker do not trigger it.
- Tried end to end on two computer-voice recordings transcribed on the Mac with a
  small Whisper model: found the rushed result in one, and the missing result and
  "we" steps in the other. No human recordings yet. Not connected to the app.

## Engine answer map, #60 (in progress) — 2026-12-29

- Built: sentence splitting that points at words, cautious rules for setup, task,
  action, result and reflection, a strict check on AI label replies, and a
  scoring tool. The engine works with AI off. Nothing is connected to the app.
- Quick check on made-up sentences, judged by the author: the first batch had 5
  wrong labels out of 13, mostly numbers read as results. After fixing the causes,
  a second new batch had 15 of 15 right, with 17 of 32 left unsure. This is not an
  accuracy measurement.
- Not done: accuracy against human labels (needs #58), and the blind comparison of
  two AI models (needs API access).

## Engine speech signals, #59 — 2026-12-29

- Marc approved work beyond Week 1, including the speech engine, on 2026-12-29.
- Fillers: "you know" and "I mean" now count when punctuation sets them off from
  the sentence. Punctuation is read from the word list or, when words arrive
  without it, from the full text. Rules version is now `fillers-ts-2026-12`.
- Pace: sections are even in size, answers under 15 words report no pace, and
  the results screen shows the average and each section.
- New for the engine only: pause candidates (0.7 s, provisional) and wording
  signals ("I" and "we", figures, hedges). Neither is shown to users.
- Limits: tests use made-up sentences, not real recordings. Attempts saved before
  this change were counted with the older filler rules, so comparing an old and a
  new attempt can show one or two extra fillers.
- No visual check on a device; the change is text in an existing card.

## Explicitly approved SL-32 Firebase auth for `/transcribe` — 2026-12-20

- User explicitly approved the #32 cross-team auth change on 2026-12-20
  (backend API/auth change outside the Week 1 mobile scope). Design:
  `docs/superpowers/specs/2026-12-20-sl32-firebase-auth-design.md`; plan:
  `docs/superpowers/plans/2026-12-20-sl32-firebase-auth.md`; contract:
  `docs/contracts/transcribe-auth-v1.md`.
- Work is on `feat/sl-32-auth` in isolated worktrees of both repositories.
  Both branches were pushed to GitHub (`f2e89b3` mobile, `25d5011` backend).
  Nothing was merged or deployed, and Railway settings were not changed.
- Mobile: `transcribeAudio` gets the Firebase ID token before reading the
  recording or calling `fetch`, sends `Authorization: Bearer <token>`, and maps
  no user, token failure and HTTP 401 to sign-in copy without Firebase details.
  Caller signature and transcript validation are unchanged. No screen changed,
  so no Mobbin research or rendered UI inspection is claimed.
- Backend: Firebase Admin verification middleware runs before Multer; all auth
  failures return `401 { "error": "Authentication required" }`; only
  `req.auth.uid` is kept; the `{ text, words }` success body is unchanged.
  `FIREBASE_PROJECT_ID` is required (fails closed, value never echoed).
  Revocation is not checked (no service-account key).
- Web: the service keeps a browser `blob:` upload path with a regression test,
  so the Expo web target is treated as supported. The Bearer header makes web
  uploads preflighted; the backend now answers preflight for exact origins in
  `CORS_ALLOWED_ORIGINS` and allows `Authorization`/`Content-Type`.
- Baseline before changes: backend 1/1 tests; mobile 124/124 Node tests,
  `npx tsc --noEmit` exit 0, `npm run lint` exit 0.
- Verification after changes: backend `npm test` 23/23 (missing, malformed,
  empty and rejected tokens return 401 with verifier/Multer/OpenAI counters
  proving no parsing or transcription; valid token order is verify, Multer,
  OpenAI; config sentinel and token/uid/transcript are absent from logs; CORS
  preflight). Swapping the middleware order made 8 backend tests fail.
  Mobile `node --test scripts/*.test.cjs` 128/128 (4 new auth tests, both
  upload tests assert the header); `npx tsc --noEmit` and `npm run lint` exit 0.
- Rollout (Technical Lead): ship mobile header first, set
  `FIREBASE_PROJECT_ID` (and `CORS_ALLOWED_ORIGINS` for web) in Railway, then
  merge/deploy the backend, then smoke-test 401 without a token and 200 with
  one. GitHub shows `railway-app[bot]` production deployments of backend
  `main` commits through `e1897c5` (2026-08-12) but none for the two later
  `main` commits, so whether merging auto-deploys today is unconfirmed; treat a
  merge as a possible production deploy. Live Railway validation is pending.
- `npm audit` in the backend went from 4 to 12 advisories. All 8 new ones are
  moderate and come from one transitive `uuid <11.1.1` chain under
  `firebase-admin`'s Firestore/Storage dependencies, which this code does not
  use. The four existing advisories (body-parser, multer, proxy-addr, qs) are
  unchanged and were not addressed here.

## Explicitly requested SL-03 research — 2026-11-11

- User authorized implementation of issue #10's dataset inventory on a branch.
  Scope is offline dataset research; this does not advance any mobile journey
  or change speech-engine, backend, auth or infrastructure behavior.
- Plan: `docs/superpowers/plans/2026-11-11-sl-03-corpus-inventory.md`.
  Report: `docs/audits/sl-03-corpus-inventory.md`.
- Reconciled 8,703 local MP3s into 5,898 regular and 2,805 distinct reported
  recordings. References: 2,474 validated, 97 pending, 3,327 absent. Full
  per-record outputs remain ignored; only aggregate evidence and a synthetic
  manifest template are checked in.
- Verification: 10 focused fixture tests pass; independent TSV checks and
  local `afinfo` duration inspection pass for ten seeded sample recordings.
  No OpenAI/backend requests, accuracy claims, audible review, UI changes,
  Mobbin research or rendered UI inspection are claimed for this research task.
- User explicitly deferred the audible-reference preservation check to #11's
  ten-recording listening/ASR comparison. No audible fidelity is claimed here;
  the original download terms/receipt remain a documented rights question.
  Issue #10 remains open during PR review.
- User stopped PR progression and requested a coding-style/comment review.
  Compared the audit implementation with `speechEngine/fillers.ts` and its
  documented preference for named helpers, ordinary loops and clear conditionals.
  Replaced compressed comprehensions/nested conditionals and added comments
  explaining labels, reported-recording counts, exclusions, hashing, split
  checks, seeded sampling and private output files. Added fixture comments too.
- Readability verification: all 10 Python tests pass. A real local rerun produced
  byte-for-byte identical manifest, aggregate inventory and review-sample files.
  This pass adds no ticket functionality or paid API calls. The user then
  authorized committing these edits, pushing the research branch and submitting
  the issue-linked PR for teammate review. No later-ticket implementation is
  included in that review request.
- Submitted [PR #30](https://github.com/BigZ509/speaklab/pull/30) from
  `research/sl-03-corpus-inventory` to `main`, linked to issue #10, and requested
  `RJelsewhere`'s review. Fresh checks passed: 10 Python tests, 36 Node
  regressions and diff/privacy verification. No merge or issue closure was
  performed.

## Current authorization

- Active week: **Week 1 — baseline and contract**
- Authorized Mobile Engineer B scope: question selection and fixture-driven
  recording/results UI with explicit idle, recording, submitting, success,
  error, permission-denied, and empty-response states.
- Current task: research iOS recording and transcription-results interfaces
  before substantial UI changes.

## Week 1 research status

- Mobbin MCP is verified working through live iOS screen searches on
  2026-10-31. Reference URLs and inspected observations are recorded in
  `docs/design/MOBBIN_RESEARCH.md`.
- Research covers recording, transcript, feedback, and interview-preparation
  experiences. A direct speech-practice reference is available from Speak;
  named searches for Yoodli and Orai did not yield those products, so they
  are not cited as evidence.
- Next decision: review and select the Week 1 visual/interaction direction
  before implementation. No production screen changes have started.

## Week 1 proposed design (pending final approval)

- Selected direction: **Focused Practice Studio** — warm off-white surfaces,
  strong readable typography, a cobalt/indigo primary action, and restrained
  feedback presentation.
- Design-system proposal: `docs/design/DESIGN_SYSTEM.md`.
- Full scope, architecture, implementation order, and acceptance criteria:
  `docs/superpowers/specs/2026-10-31-focused-practice-studio-design.md`.
- Interactive visual preview: `docs/design/focused-practice-studio-preview.html`.
- No application code has been changed for this proposal; final design approval
  is the gate before implementation.

## Week 1 implementation in progress

- Rewrote `speechEngine/fillers.ts` in the original straightforward helper-and-loop style while preserving normalization, timestamps, adjacent-filler context, and multi-word phrase matching. Focused filler tests and the full 36-test Node regression suite pass.

- Dedicated worktree: `/private/tmp/speaklab-week1-focused-practice-studio` on
  `feat/week1-focused-practice-studio`; the original `main` checkout remains
  untouched.
- Implemented: semantic practice tokens, deterministic filler-count helpers,
  reusable prompt/recording/review/submission/feedback/transcript components,
  and single-surface practice-tab composition using the existing hook.
- Existing local hook changes on `main` (logging and safer URI capture) were
  intentionally not transferred because this UI does not depend on them.
- Verification so far: TypeScript check, focused practice tests, and existing
  submission tests pass. Rendered iOS inspection remains required before the
  Week 1 completion claim.

## Visual QA attempt — blocked

- 2026-10-31: `xcrun simctl list devices available` failed because
  CoreSimulatorService/simdiskimaged was unavailable (`Connection refused`,
  no simulator device set). No iOS simulator screenshots can be claimed.
- Web fallback reached the actual Expo app at `http://localhost:8081/login`,
  but the authenticated Practice route is correctly guarded. No test account
  or safe fixture-login path is available, so recording/result screens cannot
  be inspected without credentials or an auth-bypass change (out of scope).
- Strongest non-device verification completed: TypeScript no-emit check; Expo
  lint with zero errors; 26 Node tests including recording submission,
  duplicate-submit protection, deterministic filler totals, and transcript
  selection rendering.
- Remaining acceptance evidence: authenticated iOS rendering at compact and
  large device sizes; live microphone/playback interaction; live Railway
  transcription validation. The last item is explicitly unverified.

## Development-only preview

- Added `app/week1-preview.tsx`, protected by `__DEV__` and redirecting to
  `/login` in production builds. It never invokes Firebase, the recording
  hook, or the Railway backend.
- The route labels itself `DEVELOPMENT PREVIEW · FIXTURES ONLY` and provides
  deterministic idle, recording, recorded, processing, results, empty,
  error, and permission-denied states.
- Route guard is regression-tested. TypeScript and 27 Node tests pass; Expo
  lint passes with zero errors.
- Web screenshot attempt remains blocked: this command environment terminates
  Expo dev-server processes after a command returns, and a detached attempt
  could not bind localhost (Chrome received `ERR_CONNECTION_REFUSED`).
  Therefore no screenshot or visual inspection is claimed from this preview.

## Native simulator retry

- Elevated `xcrun simctl list devices booted` verified iPhone 17, iOS 26.5
  (`2A06F270-C9C4-4A16-B067-B5D5B67A4A6F`) is booted.
- Expo launched the feature-worktree bundle on port 8082 and a direct
  `exp://192.168.1.28:8082/--/week1-preview` link reached the fixture screen.
- The preview’s accessible content confirms the development label, static
  prompt, and all fixture-state controls. However an Expo red error overlay
  from the existing `auth/invalid-api-key` configuration is rendered above it,
  repeatedly originating from `app/(tabs)/signup.tsx` importing Firebase.
- No screenshot evidence is claimed as a clean visual QA artifact because the
  overlay obstructs the fixture UI. Firebase configuration was not changed.

## Editorial implementation visual QA

- Native iPhone 17 preview was reopened successfully via the development-only
  route. The actual fixture idle and results screens were inspected.
- Findings: safe-area spacing clears the Dynamic Island; serif headings create
  a distinct editorial hierarchy; the prompt card reads as a coherent surface;
  filler breakdown retains factual counts; transcript remains the dominant
  result artifact. Preview-state selector and fixture label are development
  tooling, not production UI.
- Screenshots: `docs/design/explorations/native-preview-idle-after.png` and
  `docs/design/explorations/native-preview-results-after.png`. The idle
  capture was taken while Expo Go was opening and is not accepted as final
  UI evidence; the results capture is a valid fixture-only native render.
- Validation after editorial refinement: TypeScript no-emit passed, Expo lint
  passed with zero errors, and 28 Node tests passed.

## Final native verification — iPhone 17 (2026-10-31)

- Relaunched the development-only preview from this feature worktree on the
  booted iPhone 17 simulator (iOS 26.5) and waited until the Expo opening
  transition had cleared before each capture.
- Valid, settled SpeakLab fixture captures are saved as:
  - `docs/design/explorations/native-preview-idle-final.png`
  - `docs/design/explorations/native-preview-recording-final.png`
  - `docs/design/explorations/native-preview-recorded-final.png`
  - `docs/design/explorations/native-preview-results-final.png`
- Each capture visibly contains the `DEVELOPMENT PREVIEW · FIXTURES ONLY`
  label and the SpeakLab practice surface; none is an Expo loading screen or
  error overlay. These are fixture demonstrations, not live backend results.
- Visual inspection findings: the content clears the Dynamic Island; cards,
  controls, and primary action remain inside the viewport; serif display text
  is consistent across practice and review; and transcript and filler content
  remain readable. The state-picker chips are intentionally isolated to the
  development preview and are not part of the production practice experience.
- No genuine visual or functional defect was found in this final pass, so no
  production UI change was made.
- The preview remains development-only: `app/week1-preview.tsx` returns a
  `Redirect` before rendering fixtures when `__DEV__` is false. Its existing
  regression test covers the explicit guard. A fresh `NODE_ENV=production`
  iOS Expo export completed successfully; its generated output contains no
  `DEVELOPMENT PREVIEW` or `FIXTURES ONLY` fixture label.
- Deferred live verification: microphone permission/capture, native playback,
  and a successful Railway transcription request remain unverified. The
  fixture preview intentionally cannot exercise them and must not be used as
  evidence that they work.

## Week 1 visual-fidelity recovery — iPhone 17 (2026-10-31)

- Visual-fidelity audit: `docs/design/VISUAL_FIDELITY_AUDIT.md`. It compares
  the inspected Editorial and Recording Instrument concept files against the
  prior native capture, identifies composition as the primary issue, and
  excludes unsupported reference affordances such as pause, add time,
  alternate prompts, and generic coaching.
- Recovery implementation: a 56px tabular timer and 128px cobalt recorder are
  composed as one stage with three state-distinct concentric rings. The ring
  pulse is state-only (not audio-reactive) and is disabled when reduced motion
  is enabled. Prompt, review, results header, factual filler summary, and
  bounded selectable transcript surfaces now use the same editorial rules,
  spacing, geometry, and cobalt accent.
- Development preview separation: `/week1-preview?state=<fixture>` is a
  development-only, control-free screenshot mode. It remains labelled
  `DEVELOPMENT PREVIEW · FIXTURES ONLY`; the unparameterized route retains
  the state selector. Fixtures never invoke Firebase, the recording hook, or
  Railway, and `__DEV__` still redirects in production.
- Native, settled, control-free fixture captures from the booted iPhone 17
  iOS 26.5 simulator are saved as `native-recovery-idle.png`,
  `native-recovery-recording.png`, `native-recovery-recorded.png`,
  `native-recovery-processing.png`, `native-recovery-results.png`,
  `native-recovery-error.png`, and `native-recovery-permission.png` under
  `docs/design/explorations/`. Each is 1206×2622.
- Before saving, the Simulator accessibility tree was checked for expected
  SpeakLab fixture content rather than an Expo loading screen or error overlay.
  Recording and results inspection confirmed Dynamic Island clearance, visible
  ring contrast, a central timer/control stage, and readable actual transcript
  and factual filler content.
- Actual-image comparison boards are `recording-fidelity-comparison.svg` and
  `results-fidelity-comparison.svg`, arranged as Reference concept | Previous
  native | Updated native. They link only inspected reference PNGs and real
  Simulator PNGs; no generated image is represented as a native capture.
- A second-size attempt used the available iPhone 17e (1170×2532). It booted,
  but opening the Expo deep link failed with
  `LSApplicationWorkspaceErrorDomain` code `115` because the device has no
  `exp://` handler. Installing Expo Go or a development build is outside this
  Week 1 authorization, so no 17e application screenshot is claimed.
- Remaining unverified integrations are unchanged: live microphone permission
  and capture, native playback, and a successful Railway transcription request
  were not exercised by fixture rendering.

## SpeakLab 2.0 research sprint

- Completed three Mobbin research batches: speech/practice, consumer
  composition, and minimal expressive recording interfaces.
- Inspected and documented 16 verified iOS screen references across 15 apps
  (some references were previously verified in this Week 1 thread).
- Research-only stopping point reached: no additional application changes are
  authorized until the Phase 5 design-synthesis review.

## Initial repository condition

- Expo Router application with authentication routes, tab navigation, login
  and signup forms, and a recording/submission interface.
- Firebase Auth and Firestore are configured in the mobile app.
- Recording uses `expo-audio`; submission targets a Railway transcription
  endpoint.
- Existing tests are Node-based regression scripts in `scripts/`.

## Risks and blockers

- No connected Mobbin research tool is available in this session.
- The transcription endpoint has recently returned HTTP 404 and requires
  backend-owner confirmation before transcript UI can be verified end to end.
- The project uses Expo SDK 54 while the installed iPhone Expo Go is SDK 58;
  physical-device testing requires an SDK upgrade or a compatible development
  build.
- Current visual styling is largely local and lacks documented shared tokens.

## Log format for an authorized week

Record approved scope, references, selected direction, planned tasks,
implementation and iteration evidence, files changed, visual inspection,
tests, blockers, review questions, and deferred work.

## Recording Composition Recovery — final verification (2026-10-31)

- Scope: Week 1 recording presentation only, on the existing isolated
  `feat/week1-focused-practice-studio` worktree. No results-screen, backend,
  authentication, speech-engine, or navigation changes in this recovery.
- The live recorder and development preview share `PracticeSession`, the compact
  serif prompt, and `RecordingControl`. The timer uses native iOS Didot at
  128px/136px; concentric rings are 340/268/210px around a 164px cobalt action.
  The timer remains display-sized at large accessibility settings while labels
  and prompt text scale. Status text can wrap. Motion starts conservatively
  and follows the system reduced-motion preference.
- Fresh final native capture: `docs/design/explorations/native-fixture-recording-final.png`,
  captured from the fully loaded iPhone 17 (iOS 26.5) after restarting Expo Go.
  The development-only URL is `/week1-preview?state=recording&capture=1`.
  Fixture controls and banner are absent in this explicitly requested capture
  mode; the ordinary preview retains its developer controls and production
  continues to redirect before rendering fixtures.
- Visually compared the final capture with `instrument-recording.png`.
  The large high-contrast timer, cobalt center, three ring layers, restrained
  context label, and open recording stage retain the approved direction.
  Remaining deliberate differences: the real practice question appears above
  the timer, a square Stop action replaces the concept's microphone while
  recording, and unsupported Pause/Add time controls are omitted. The native
  canvas is warm off-white rather than the concept's gray field.
- Earlier actual native refinement captures remain available as
  `native-fixture-recording-pass1.png` and `native-fixture-recording-pass2.png`.
  The refreshed `recording-composition-comparison.png` contains the supplied
  concept phone region, old native capture, and final native capture with
  original aspect ratios. `recording-before-after.html` embeds both native
  images for standalone viewing.
- Fresh verification: `npx tsc --noEmit` exited 0; `npm run lint` exited 0;
  `node --test scripts/submission.test.cjs scripts/remaining.test.cjs scripts/practice-ui.test.cjs`
  passed 34/34 tests with zero failures. Tests include timer minute boundaries,
  start/stop callbacks, reduced-motion preference changes, clean preview
  transition, production preview redirect, and existing submission regressions.
- Existing production iOS export completed successfully and contained zero
  development fixture-label/error-marker matches. Final continuation made no
  product code changes after the fresh verification.
- Evidence limit: native fixtures prove presentation and fixture transitions.
  Live microphone permission/capture/playback and a successful Railway request
  remain unverified. There is no remaining blocker to reviewing the recording
  screen's visual composition.

## Week 1 / Expo SDK 58 temporary integration — 2026-10-31

- Created `integration/week1-sdk58` from `feat/week1-focused-practice-studio`
  at `618dcba`, fetched `origin/main` (`c568772`), and merged it only into the
  temporary branch (`f65f0bb`). Local `main` and the feature branch were not
  modified. Nothing was pushed.
- Installation initially failed because main specified ESLint 4 against the
  SDK 58 Expo lint configuration. Corrected ESLint to `^9.39.1`, removed the
  unused `expo-av` dependency/import/test stub, and used `expo install --fix`
  to align Expo 58.0.22, audio 58.0.11, Router 58.0.29, and Metro runtime
  58.0.16. Added SDK-compatible `expo-file-system` 58.0.13 for audio upload.
- Fixed only upgrade-triggered compatibility errors: removed obsolete
  `newArchEnabled` and Android `edgeToEdgeEnabled` config fields; used Router's
  compatible PlatformPressable and updated symbol/color types; initialized
  the animation value with lazy state and synchronized preview query changes
  without an effect, satisfying the new React lint rules. Recording styles,
  prompt, design tokens, and speech-engine algorithms were preserved.
- Real device-path test: updated official Expo Go to 58.0.7 on the iPhone 17
  simulator, loaded the normal authenticated `/` route with Home/Explore tabs,
  and used the real `useAudioRecording` hook. No fixture route or authentication
  bypass was used. Native recording state and duration advanced, Stop produced
  an actual M4A file, and Replay progressed from time 0 to 21.407 seconds before
  reporting `playing: false` at the end. `afinfo` confirmed a 21.407347-second,
  44.1kHz stereo AAC recording. Temporary native-state logging was removed.
- The first real submission reproduced SDK 58's `Unsupported FormDataPart
  implementation` error. Root cause: Expo's current fetch/FormData rejects
  legacy React Native `{ uri, name, type }` file descriptors. Native File.slice
  also relies on React Native Blob behavior that rejects typed-array input.
  The final fix appends Expo's native File directly. The POST endpoint, `audio`
  field, `.m4a` filename, response validation, and filler analysis remain intact;
  browser blob URLs retain a browser-only fetch path. This follows Expo's
  documented native File multipart upload pattern:
  https://docs.expo.dev/versions/latest/sdk/filesystem/#uploading-files-using-expofetch
- Retried from the actual recorded state: Railway POST succeeded and the app
  displayed a validated transcript (`you`) with zero filler words. A GET probe
  had returned `Cannot GET /transcribe` (404), which did not establish POST
  availability; the successful app submission is the accepted backend evidence.
- Evidence: `docs/design/explorations/sdk58-live-recording.png` shows real
  elapsed recording; `sdk58-live-transcription.png` shows the returned result.
  These are actual native, nonfixture captures. Expo Go's blue developer-tools
  button is visible and is not part of the product design.
- Final checks: installation succeeded without force/legacy-peer-deps;
  `expo install --check` reported dependencies up to date; Expo Doctor passed
  20/20; TypeScript and lint exited 0; all existing regression tests plus two
  upload regressions passed (36/36). Production iOS Expo export succeeded at
  `/tmp/speaklab-sdk58-ios-export`. `git diff --check` passed.
- Merge assessment: no remaining SDK compatibility failure was found in the
  tested iOS path. Audible speech quality still needs a spoken-audio check:
  the Simulator capture's small AAC payload is consistent with silence, and
  successful native capture/playback/upload does not prove intelligible voice
  input or transcription accuracy. A physical-device check remains advisable.
- `npm audit` reports 30 advisories (25 moderate, 5 high), including Firebase/
  Firestore/grpc and zod. These were not addressed with unrelated major
  upgrades or a Firebase downgrade; no dependency audit claim of safety is made.

## PR #7 conflict resolution — 2026-10-31

- Fetched `origin/main` at `2456f51` in the existing integration worktree.
  The worktree already held the pending merge of that exact revision with its
  conflicts marked resolved. Verified that `package.json` and `package-lock.json`
  retain the tested SDK 58 integration versions from `bfcc52f`, their root
  dependency declarations agree, and `expo-av` is absent.
- Validation of the resolved tree: `npm ci` succeeded; Expo Doctor passed
  20/20; TypeScript and lint exited 0; all 36 regression tests passed;
  `git diff --check` passed and no unmerged paths remain.
- Installation still reports 30 audit advisories (25 moderate, 5 high) and
  an ESLint 9 deprecation warning. No unrelated dependency upgrades were made.
- Completed the merge on `integration/week1-sdk58` only. No UI, speech-engine,
  or separate checkout files were changed as part of this conflict resolution.

## Nia interview UI, table concept — 2027-01-01

- Built a new development-only preview at `/nia` from `origin/main` at `837147d`.
  No existing screen, engine or backend code changed. Design rules, tokens and
  limits are in [NIA_UI.md](../design/NIA_UI.md).
- Added `react-native-svg` 15.16.0, Gabarito and Figtree. That is the version
  Expo SDK 58 bundles, so the preview runs in Expo Go without a new build.
- Mobbin: looked at Duolingo's
  [call with Lily](https://mobbin.com/screens/e8f6a18b-fce7-4236-bb62-739cb54cb3e7)
  and [Falstaff speaking exercise](https://mobbin.com/screens/ed122717-5018-4352-9b1d-673adcf0ecbe).
  Took the unframed, full-screen character made of simple shapes. Did not copy the
  characters or layouts.
- Tapped through a full two-question interview in Chrome at 390x844, and at 375x667
  with reduced motion: retry, rejected note and ending included. No page errors,
  sideways scrolling or targets under 44pt were reported.
  [Screenshots](../design/explorations/nia-table-2027-01/).
- That run found a bug the unit tests missed: a clip slightly shorter than its
  timing data froze Nia after her first line. Fixed, with a test.
- Not tested: iPhone, VoiceOver, large text, real microphone.

## Nia interview with the real microphone and sign-in — 2027-01-01

- Replaced the sample answers in `/nia` with the phone's microphone, the existing
  transcription service and the feedback engine. Added sign in, sign up, password
  reset and sign out in the new design, using the existing Firebase accounts.
- Tested in Chrome at 390x844, and at 375x667 with Reduce Motion, using a fake
  microphone, sign-in and transcription service: wrong password, lost connection and
  resend, an empty answer, follow-ups, two kinds of note, playback, retry, saving,
  reload and sign out. No page errors. 297 Node tests, TypeScript and lint pass.
- The iPhone Simulator opens on the new Home. A real recording on an iPhone, the
  silent switch, phone calls and VoiceOver are not tested yet.
- Other screens were drafted and set aside. They need approval one at a time.
