# SL-07 CSV Annotation Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide a private-friendly spreadsheet workflow to label five clips independently and validate structured event exports.

**Architecture:** Keep clip metadata and annotation events in separate CSV schemas. Supply synthetic templates and fixtures in Git, with all real work confined to ignored local files. A small Python standard-library validator parses files into records and tests edge cases.

**Tech Stack:** CSV, Markdown, Python standard library, unittest.

**Spec:** `docs/superpowers/specs/2026-12-15-sl-07-csv-annotation-workflow-design.md`

## Global Constraints

- Never commit real clip IDs, paths, audio, source transcript text, speaker IDs, or annotations.
- Local-only spreadsheets and playback for real data.
- Match SL-05 label and confidence versions.
- Do not build an app or change speech/backend code.

## Review Focus

- Empty-but-complete clip vs. in-progress clip.
- Paired blank times for unknown events.
- UTF-8 quoting and punctuation.
- Multiword repair, UNCLEAR span, zero-event clip, deliberate disagreement.
- Referential integrity between clip/reviewer aliases and event rows.
- Speaker privacy and local data guidance.

### Task 1: CSV schemas and synthetic examples

**Files**
- Create: `benchmarks/manifests/annotation-clips-template.csv`
- Create: `benchmarks/manifests/annotation-events-template.csv`
- Create: `benchmarks/manifests/annotation-demo-clips.csv`
- Create: `benchmarks/manifests/annotation-demo-events.csv`
- Create: `benchmarks/manifests/annotation-demo-adjudicated-events.csv`

- [x] Add exact headers from the spec and empty templates.
- [x] Add synthetic multi-reviewer examples covering required edge cases.
- [x] Keep only synthetic aliases, paths and speech.

### Task 2: Validator and tests

**Files**
- Create: `benchmarks/scripts/validate_annotations.py`
- Create: `benchmarks/scripts/test_validate_annotations.py`

- [x] Write tests for valid import, UTF-8 quoting, empty complete clips, unknown paired times, invalid labels/confidence/time, missing join, duplicate IDs, and clip duration bounds.
- [x] Run tests and confirm expected failures.
- [x] Implement a standard-library validator that parses clip and event CSVs and returns actionable row errors.
- [x] Run tests and demo import to confirm pass.

### Task 3: Reviewer workflow and docs

**Files**
- Create: `benchmarks/annotation-workflow.md`
- Modify: `benchmarks/README.md`

- [x] Document local clearance, private alias map, ignored working folder, spreadsheet setup, millisecond audio playback, independent second review, export settings, adjudication, and checklist.
- [x] State how to run validator and expected successful output.
- [x] Link workflow and schemas from README; confirm no real data is tracked.

## Self-review

- Each issue #14 task is covered by schemas, playback guidance, reviewer checklist, and import validation.
- Synthetic files prove formatting only. Five-clip human calibration remains a separate activity.
- No separate platform, dependencies, or production code is in scope.
