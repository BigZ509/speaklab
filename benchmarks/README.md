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

Keep each manifest's audio identifier aligned with its local file in `datasets/`.

## SL-08 baseline speech-evaluation harness

[`scripts/eval_speech.py`](scripts/eval_speech.py) scores ASR transcripts and
predicted disfluency events against adjudicated gold using
[guidelines v1.0](annotation_guidelines.md): Verbatim and Content WER,
one-to-one event matching (250 ms midpoint collar, overlap for repetitions and
restarts), per-category TP/FP/FN/P/R/F1 with `FILLED_PAUSE` as the headline,
and filled-pause count MAE. `UNCLEAR` spans are excluded (predictions masked
within a 200 ms buffer), unknown-time events are reported separately, and
clips not marked `complete` are skipped. Zero denominators are reported as
undefined (`null` in JSON) beside their raw counts.

Inputs are JSON; see the module docstring and the synthetic
[gold](manifests/eval-demo-gold.json) and
[predictions](manifests/eval-demo-predictions.json). Run the sample:

```bash
python3 benchmarks/scripts/eval_speech.py \
  --gold benchmarks/manifests/eval-demo-gold.json \
  --predictions benchmarks/manifests/eval-demo-predictions.json \
  --output-dir benchmarks/results/sl-08-sample-local
```

Expected headline: `FILLED_PAUSE: TP=1 FP=3 FN=1 P=0.250000 R=0.500000
F1=0.333333` and `Filled-pause count MAE: 0.250000 over 4 clips`. It writes
`per_clip.csv` and `summary.json` (versions, config, denominators and
exclusions) to the ignored output directory. Test with:

```bash
python3 -m unittest discover -s benchmarks/scripts -p 'test_eval_speech.py'
```

Synthetic results check scorer behavior only; they are not an ASR accuracy
claim.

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
