# SL-06 Analysis Result Contract and Mock UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the practice results UI a versioned result contract and safe fixtures for success, empty, malformed, and unavailable-data states.

**Architecture:** Keep the live transcription response and recording hook unchanged. Normalize current transcript/filler data at the practice presentation boundary, render normalized events and availability states through the existing results UI, and exercise the model with development-only fixtures.

**Tech Stack:** Expo Router, React Native, TypeScript, existing Node test runner and TypeScript transpiler; no new packages.

**Spec:** `docs/superpowers/specs/2026-12-14-sl-06-analysis-result-contract-design.md`

## Global Constraints

- Preserve existing transcription, authentication, recording, and submission behavior.
- Do not change backend requests/responses or speech-engine algorithms.
- Keep fixture data in the development-only preview; production screens use live results only.
- Unknown or malformed timestamps must not be presented as precise timing or enable seeking.
- Use explicit unavailable/unknown values for pace, pauses, and model provenance that the current API does not return.
- Add no dependencies and do not duplicate issues #3 or #4.

## Review Focus

- Empty successful transcript: show the existing empty copy and avoid fake events (Task 2 render test).
- Unknown word timestamps: preserve the word/event without displaying a precise time or seek action (Tasks 1 and 2 tests).
- Malformed event indexes or intervals: reject the normalized view model and display safe fallback state (Tasks 1 and 3 tests).
- Absent live pace, pauses, or model metadata: show unavailable labels rather than fixture values (Tasks 1 and 2 tests).
- Existing live service and submission errors: preserve validation, loading, retry, and error behavior (Task 2 regression tests).

---

### Task 1: Versioned results model and live adapter

**Files:**
- Create: `components/practice/analysis-result.ts`
- Create: `scripts/analysis-result.test.cjs`
- Test: `scripts/analysis-result.test.cjs`

**Interfaces:**
- Consumes: `TranscriptResults` from `scripts/types/types.ts` and `FillerResults` from `components/practice/feedback.ts`.
- Produces: `AnalysisResult` v1, `mapLiveAnalysisResult(transcript, fillerResults)`, and `isAnalysisResult(value)`.
- `AnalysisResult` fields: `schemaVersion: 1`; `status: 'success' | 'empty' | 'error'`; source provenance with nullable provider/model/modelVersion; transcript text and word records with nullable start/end seconds; filler events with phrase, nullable word indexes and nullable times; pace and pause availability values.

- [x] **Step 1: Write failing tests** for success mapping, event-to-word index mapping, unavailable pace/pause/model values, empty results, unknown timestamps, and rejection of invalid indexes/reversed intervals.
- [x] **Step 2: Run `node --test scripts/analysis-result.test.cjs`** and confirm expected failures because the model and adapter are absent.
- [x] **Step 3: Implement the v1 types and minimal adapter/guard** in `components/practice/analysis-result.ts`. Match a filler event using the phrase and both original word boundaries. Leave indexes null when a match is missing or ambiguous.
- [x] **Step 4: Run the focused test** and confirm all mapping and guard cases pass.

### Task 2: Results UI for events and unknown values

**Files:**
- Create: `components/practice/analysis-result-view.tsx`
- Modify: `components/practice/transcript-panel.tsx`
- Modify: `components/recording/record-button.tsx`
- Modify: `scripts/analysis-result.test.cjs`
- Test: `scripts/practice-ui.test.cjs`
- Test: `scripts/submission.test.cjs`

**Interfaces:**
- Consumes: `AnalysisResult` and `mapLiveAnalysisResult` from Task 1.
- Produces: a results composition that shows filler events against words when indexes are known, otherwise keeps the transcript readable and labels event timing unavailable; pace, pauses, and source/model metadata use explicit unavailable copy.

- [x] **Step 1: Write failing render tests** for one highlighted filler event, unknown/zero-duration timestamp fallback, unavailable pace/pause/provenance labels, and empty transcript copy.
- [x] **Step 2: Run focused UI and submission tests** and confirm the new render expectations fail while existing service/submission cases still describe current behavior.
- [x] **Step 3: Implement the results composition** using existing tokens and components. Keep the existing loading, error, retry, and transcript behavior; do not add playback seeking.
- [x] **Step 4: Run `node --test scripts/analysis-result.test.cjs scripts/practice-ui.test.cjs scripts/submission.test.cjs`** and confirm all tests pass.

### Task 3: Fixtures, preview states, and mapping note

**Files:**
- Create: `components/practice/analysis-result-fixtures.ts`
- Create: `docs/planning/analysis-result-mapping.md`
- Modify: `app/week1-preview.tsx`
- Modify: `scripts/analysis-result.test.cjs`

**Interfaces:**
- Consumes: Task 1 model/guard and Task 2 results composition.
- Produces: normal, empty, and malformed fixture states in the development preview plus a concise live API mapping note.

- [x] **Step 1: Write failing tests** for normal, empty, and malformed fixture behavior, including preview production-route guard.
- [x] **Step 2: Run the focused test** and confirm the fixture/preview cases fail before implementation.
- [x] **Step 3: Add the three fixtures and preview states.** Keep all fixture use behind the existing development-only preview route and ensure malformed data takes the safe fallback path.
- [x] **Step 4: Document current live mapping and missing fields** in `docs/planning/analysis-result-mapping.md`, including that current API responses do not supply pace, pauses, or model-version metadata.
- [x] **Step 5: Run `node --test scripts/analysis-result.test.cjs scripts/practice-ui.test.cjs scripts/submission.test.cjs`, `npm run lint`, and `npx tsc --noEmit`; run `git diff --check`.** Expected: all checks exit 0.

## Self-review

- Spec coverage: Task 1 defines the typed versioned contract and adapter; Task 2 renders timestamped filler events and unavailable/uncertain values while preserving existing result and submission behavior; Task 3 supplies the required fixtures, preview states, mapping note, and verification.
- Interface consistency: Task 1's `AnalysisResult` and adapter feed Task 2; Task 3's fixtures and preview consume the same guard and presentation component.
- Review-focus coverage: Empty, unknown timestamp, malformed indexes/ranges, absent live fields, and current submission errors each have an explicit test in the owning task.
- Proportion: Three tasks keep the data contract, view behavior, and fixture/documentation work independently reviewable without touching service or speech-engine code.
- Review follow-up covered repeated and zero-duration words, transcript formatting, chronological event order, accessible counts, and a single action that starts another recording. The preview tests render the real results view for all three fixtures.
