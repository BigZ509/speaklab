# Transcription Benchmarks

This directory holds dataset research and reproducible evaluations for the
transcription backend. An inventory is not an accuracy evaluation.

- `datasets/` — local audio fixtures; ignored by Git.
- `manifests/` — a synthetic manifest template; no source transcripts.
- `inventory/` — sanitized aggregate corpus evidence.
- `scripts/` — local research and evaluation tools.
- `results/` — generated outputs; directories ending in `-local` are ignored.

## SL-05 annotation protocol

- [Annotation guidelines v1.0](annotation_guidelines.md) defines event labels,
  scoring and review rules.
- [Blind calibration exercise](calibration-exercise.md) is completed
  independently before opening the [answer key](calibration-answer-key.md).
- [Disagreement record](calibration-disagreements.md) preserves both reviews
  and adjudication.

The exercise is synthetic text for rule calibration. It does not replace the
five-example listening calibration. Keep real clip IDs and detailed notes in
the approved local workspace, never in Git.

## SL-07 spreadsheet and CSV workflow

- [Local reviewer workflow](annotation-workflow.md) covers clearance, private
  working copies, independent review, CSV export and adjudication.
- [Clip manifest template](manifests/annotation-clips-template.csv) and
  [event template](manifests/annotation-events-template.csv) define the ordered
  schemas. Synthetic [reviewer manifest](manifests/annotation-demo-clips.csv),
  [reviewer events](manifests/annotation-demo-events.csv), and
  [adjudicated events](manifests/annotation-demo-adjudicated-events.csv) show
  an importable example, including a complete zero-event clip.
- Validate the synthetic import with:

  ```bash
  python3 benchmarks/scripts/validate_annotations.py \
    benchmarks/manifests/annotation-demo-clips.csv \
    benchmarks/manifests/annotation-demo-events.csv
  ```

  Expected: `Valid import: 6 clip-review rows, 5 events`.

Real audio, local paths, alias mappings, transcripts and annotations belong
only in `benchmarks/results/sl-07-local/`. Do not use Common Voice SPS until
the receipt/accepted terms and permission for this review are cleared.

Keep each manifest's audio identifier aligned with its local file in `datasets/`.

## SL-03 offline corpus inventory

```bash
python3 -m unittest discover -s benchmarks/scripts -p 'test_*.py'
python3 benchmarks/scripts/inventory_corpus.py \
  --corpus 'benchmarks/datasets/sps corpus 9-11' \
  --output benchmarks/results/sl-03-local --probe-sample
```

Requires Python 3.10+. Omit `--probe-sample` outside macOS (it uses `afinfo`).
No API keys, packages or network are needed; the script cannot submit a
transcription request. It produces a complete local manifest, a seeded review
sample and an aggregate inventory. Do not commit or upload the full manifest,
source transcripts, reports or audio. Current source portal terms forbid
re-hosting/re-sharing the dataset and identifying speakers.

See [the audit](../docs/audits/sl-03-corpus-inventory.md) for confirmed counts,
rights evidence, schema details, limitations and the pending listening check.
