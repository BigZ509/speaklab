# SL-09 pilot report (template)

> **This is a targeted pilot, not a representative benchmark.**
> Copy this file to `benchmarks/pilot-report.md` for #49 and fill it in with
> **aggregate, sanitised** numbers only. No clip aliases, recording or speaker
> IDs, transcripts, paths or per-clip diagnostics.

## Scope and provenance
- Corpus release, inventory digest (first 12 characters), selection seed, protocol version, guideline version.
- Clips selected: development / held-out, per duration band.
- Clearance record: confirmed (yes/no), by role and date. Do not quote it.

## Method
- Selection: eligibility rules, one clip per corpus-scoped speaker key, held-out never cue-enriched.
- Transcription: audio-first and independent; the community reference was revealed only after submissions froze.
- Calibration: how the five #41 clips were used, and whether they count toward the double-labelled set (and why).

## Annotator agreement (before adjudication)
From `pilot_gold.py agree` (`agreement.json`), per category:

| Category | Reviewer A | Reviewer B | Matched | A only | B only | Agreement 2M/(A+B) | Denominator | Unknown time (A/B) | Masked (A/B) |
|---|---|---|---|---|---|---|---|---|---|
| FILLED_PAUSE | | | | | | | | | |
| REPETITION | | | | | | | | | |
| RESTART | | | | | | | | | |
| DISCOURSE_MARKER | | | | | | | | | |
| CONTEXTUAL_FILLER | | | | | | | | | |

Transcripts: clips compared, clips differing, token edit rate.
Small denominators are reported as they are; undefined ratios stay undefined.

## Disagreements and adjudication
- Main disagreement types and how they were resolved (see `calibration-disagreements.md` for the record format).
- Unresolved material and how it was excluded.

## Random audit of single-reviewed clips
- Clips audited (count), auditor role, date.
- Findings and corrections; whether broader re-review was needed.

## Protocol changes
Summarise rows added to `pilot-protocol-changes.md` during the pilot.

## Gaps and limits
- Speaker keys are corpus-scoped and cannot prove different people.
- Textual cues in references miss fillers the references omitted.
- Prompt overlap and model-training contamination are unknown.
- Sample size: conclusions are directional only.

## Pause subset for #22
Count of clips with human pause intervals, and how they were chosen.

## Retention and deletion
Who deletes reviewer copies, private mappings and temporary exports, and by when.
