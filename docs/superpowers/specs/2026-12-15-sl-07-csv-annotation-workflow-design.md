# SL-07 CSV Annotation Workflow

## Intent

Let two reviewers label five cleared pilot clips in a spreadsheet, play local
audio in an external player, and export structured event rows for evaluation.
Avoid a bespoke annotation app.

## Privacy and clearance

The technical lead must confirm the source terms and intended use permit local
review before clips are assigned. V1 uses only local-only spreadsheet software
(Numbers, LibreOffice, or offline Excel) and local audio players. Do not use
cloud spreadsheets, synced folders, or upload real data to services.

For the private manifest, use non-reversible random aliases. Keep alias-to-source
mapping and actual file paths outside Git, for example in
`benchmarks/results/sl-07-local/`, which is ignored by the existing
`results/*-local/` rule. A committed sample contains synthetic aliases and
paths only. Speaker field contains only a split label, never a source speaker
identifier. Real text and annotations stay local under source terms.

## CSV formats

The clip manifest has one row per clip, per reviewer:

`clip_alias,local_audio_path,duration_ms,duration_provenance,split_label,reviewer_alias,annotation_status,playback_notes`

Types: alias/path/provenance/split/reviewer/status/notes are UTF-8 text;
`duration_ms` is a positive integer. `duration_provenance` describes how
duration was measured. `split_label` is train/dev/evaluation/unspecified and
does not identify a speaker. `annotation_status` is in_progress or complete.
A complete clip with no events has no event rows, distinguishing it from work
not yet reviewed.

The event CSV has one row per event:

`clip_alias,event_id,start_ms,end_ms,time_status,verbatim_text,label,reviewer_alias,confidence,rationale,guideline_version`

Types: aliases, ID, time status, text, label, reviewer, confidence, rationale,
and version are UTF-8 text; start/end are blank or non-negative integer
milliseconds. Join on `clip_alias` and `reviewer_alias`. Use stable event IDs
within a review. Allowed labels are FILLED_PAUSE, REPETITION, RESTART,
DISCOURSE_MARKER, CONTEXTUAL_FILLER, NORMAL_WORD, UNCLEAR, and optional SILENCE.
Confidence is high/medium/low. Version is v1.0.

For known time set time_status=known and require
`0 <= start_ms < end_ms <= duration_ms`. For unknown time leave both time
fields blank and set time_status=unknown. Never guess a time. SILENCE is
optional when acoustic timing is in scope.

## Workflow

1. Technical lead confirms clearance, prepares five local clips and an alias
   map, then gives each reviewer their own manifest and empty event CSV.
2. Reviewers use separate local spreadsheet copies and a local player. Choose
   a player that exposes millisecond selection positions (for example Audacity).
   Mark clip-relative start/end in milliseconds. Preserve exact audible words.
3. Reviewers follow SL-05 guidelines v1.0. Keep system predictions and the
   other reviewer's file hidden until both submissions are saved.
4. Export UTF-8 CSV, retain header rows, and disable spreadsheet date/number
   auto-formatting. Verify aliases, event IDs, labels, confidence, timing status
   and guideline version before sending files to the technical lead locally.
5. Keep both original review files unchanged. Record differences with the
   existing SL-05 disagreement template. Adjudicated gold is a third event CSV
   using reviewer_alias=adjudicated. Exclude unresolved events from scored gold
   and retain their uncertainty in the private disagreement record.

Checklist: work independently; use only audible evidence; apply label rules;
mark confidence and unclear spans; distinguish complete zero-event clips from
unreviewed clips; save before comparing; preserve both originals; adjudicate
differences; keep data local.

## Synthetic demo and validation

Commit a synthetic clip manifest, two synthetic reviewer event exports, and an
adjudicated example. Include unknown time, UNCLEAR, multiword RESTART or
REPETITION, a complete zero-event clip, UTF-8 text with comma/quotes/curly
apostrophe/em dash, and one deliberate reviewer disagreement.

Add a standard-library validator and unittest. The technical lead's “import”
means running the validator to parse rows into event records and receiving
zero errors on the demo exports. Document the exact command and output. The
validation proves the format only. It does not claim that five real clips were
annotated or that listening calibration happened.

## Deliverables and boundary

- `benchmarks/manifests/annotation-clips-template.csv`
- `benchmarks/manifests/annotation-events-template.csv`
- `benchmarks/manifests/annotation-demo-clips.csv`
- `benchmarks/manifests/annotation-demo-events.csv`
- `benchmarks/manifests/annotation-demo-adjudicated-events.csv`
- `benchmarks/annotation-workflow.md`
- `benchmarks/scripts/validate_annotations.py`
- `benchmarks/scripts/test_validate_annotations.py`
- A link from `benchmarks/README.md`

This gives a teammate a repeatable way to label five cleared clips and export
structured events. It does not do the human labeling, clear data rights, or
publish real clip details. The SL-03 listening check remains pending. No app,
backend, speech engine, or extra package changes.
