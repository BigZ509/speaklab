# SL-07 local annotation workflow

Use this workflow to prepare two independent, structured reviews of five
cleared clips. It complements [annotation guidelines v1.0](annotation_guidelines.md)
and does not replace the pending SL-03 listening check.

## Before assigning clips

The technical lead must confirm that the source terms and any required
permissions allow the intended local review, and record the clearance decision
outside Git. The Common Voice SPS receipt/accepted terms and permission for
this specific review are still unresolved; do not use those clips until cleared.
The five-clip work begins only after clips are cleared and available locally.

Use local-only Numbers, LibreOffice, or offline Excel and a local audio player.
Do not use cloud spreadsheets, synced folders, shared drives, or upload real
audio, source transcripts, or annotations to any service. Keep work in
`benchmarks/results/sl-07-local/` (ignored by Git); do not add real material to
the repository. Give clips random, non-reversible aliases. Keep the alias-to-
source mapping and actual paths in the private local workspace. Never copy a
source speaker ID; the manifest's `split_label` is only a split category.

## Files and columns

Start from the [clip manifest template](manifests/annotation-clips-template.csv)
and [event template](manifests/annotation-events-template.csv). The committed
demo files contain synthetic values only.

The manifest has one row per clip and reviewer, with these columns in order:

`clip_alias,local_audio_path,duration_ms,duration_provenance,split_label,reviewer_alias,annotation_status,playback_notes`

`duration_ms` is a positive integer. Record how it was measured in
`duration_provenance`. `split_label` is `train`, `dev`, `evaluation`, or
`unspecified`; it must not identify a speaker. Set `annotation_status` to
`in_progress` or `complete`. A complete clip with no event rows means the
reviewer heard no in-scope events; an in-progress clip with no rows is not a
zero-event result.

The event file has one row per event:

`clip_alias,event_id,start_ms,end_ms,time_status,verbatim_text,label,reviewer_alias,confidence,rationale,guideline_version`

Join rows on `(clip_alias, reviewer_alias)`. Event IDs are stable and unique
within that clip/reviewer pair. Times are integer milliseconds from the start
of the clip. For known times, set `time_status=known` and use
`0 <= start_ms < end_ms <= duration_ms`. For unknown times, leave both bounds
blank and set `time_status=unknown`; do not estimate a timestamp. Keep exact
audible words and punctuation in `verbatim_text`.

Allowed labels are `FILLED_PAUSE`, `REPETITION`, `RESTART`,
`DISCOURSE_MARKER`, `CONTEXTUAL_FILLER`, `NORMAL_WORD`, `UNCLEAR`, and optional
`SILENCE`. Use confidence `high`, `medium`, or `low`, and set
`guideline_version=v1.0`. Follow the definitions and examples in the guideline;
in particular, only clear um/uh/er/erm-type hesitations count toward the
primary filled-pause total.

## Independent review steps

1. The lead makes two separate reviewer copies of the manifest and a header-
   only event template. Assign aliases and local file paths only in each local
   copy. Keep all clip rows, including clips with no events.
2. Each reviewer listens independently with system output and the other
   reviewer's work hidden. Use a local player that exposes millisecond
   selection positions (Audacity is one option). Record clip-relative spans.
3. Apply the annotation guideline. Mark the smallest unclear span as
   `UNCLEAR`; do not guess words or time. An unknown-time audible event stays
   in the export with blank bounds and `time_status=unknown`.
4. Set every clip-review manifest row to `complete` only after review is done,
   including when the result is zero events. Save each reviewer's manifest and
   event file separately before revealing either review.
5. Export as UTF-8 CSV with the original header row. Disable automatic date and
   number conversion; check integer millisecond fields, commas, quotes, curly
   apostrophes, and dashes. Do not sort or rename columns. Preserve the two
   original exports unchanged.

## Compare, adjudicate, and import

After both independent reviews are saved, compare them and record differences
with the [SL-05 disagreement record](calibration-disagreements.md), kept in the
local workspace when it contains real references or notes. Do not alter either
original review. A designated adjudicator resolves scorable differences using
the guideline and audio. Record the adjudicated gold as a third event CSV, with
`reviewer_alias=adjudicated`; omit unresolved events from scored gold and retain
their uncertainty in the private disagreement record. Include complete
adjudicated manifest rows for clips with zero resolved events.

Run the standard-library validator from the repository root, substituting the
private local file paths:

```bash
python3 benchmarks/scripts/validate_annotations.py \
  benchmarks/manifests/annotation-demo-clips.csv \
  benchmarks/manifests/annotation-demo-events.csv
```

Expected synthetic import output:

```text
Valid import: 6 clip-review rows, 5 events
```

For the actual pilot, validate the local manifest and event export paths with
the same command. A valid import means the CSVs were parsed into event records
with zero schema, timing, label, or join errors. Attach the command and output
to the implementation PR as evidence; do not attach real CSVs, paths, or clip
details. The committed demo also has a separate adjudicated example.

Check the synthetic fixtures and validator with:

```bash
python3 -m unittest discover -s benchmarks/scripts -p 'test_validate_annotations.py'
```

These checks establish file-format behavior only. They do not show that five
real clips were reviewed, that rights were cleared, or that human calibration
has taken place.

## SL-09 pilot additions

The SL-09 pilot adds an independent, audio-first verbatim transcript for each
review (`transcripts.csv`), selection and packets prepared from a clearance
record, symmetric agreement before adjudication, and export to SL-08 gold. See
the [SL-09 section of the benchmarks README](README.md#sl-09-pilot-gold-set-tooling).
The SL-07 clip and event formats are unchanged.
