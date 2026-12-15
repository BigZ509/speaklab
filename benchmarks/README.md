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

Predictions marked `"transcript_only": true` (raw ASR output with no filler
classifier, such as SL-13 exports) are scored for WER only. Their event metrics
are reported as `not_evaluated`, because an empty event list is not "zero
fillers detected".

## SL-09 pilot gold-set tooling

[`scripts/pilot_gold.py`](scripts/pilot_gold.py) prepares and packages the
human-reviewed pilot (#16, split into #47, #48 and #49).
**This is a targeted pilot, not a representative benchmark.** Everything it
reads or writes about real recordings is private: outputs go only to folders
named `*-local`, and speaker keys are used in memory only and never written.

| Step | Command | Output (private) |
|---|---|---|
| Check capacity | `select --inventory <manifest.jsonl> --seed S --check-capacity` | Distinct eligible speakers per duration band (counts only) |
| Select | `select --inventory … --seed S [--reserved ids.txt] --out-dir …-local` | `selection.json` |
| Packets | `packets --selection … --clearance … --audio-root … --reviewers a,b --out-dir …-local` | One folder per reviewer |
| Validate | `validate --clips … --events … --transcripts …` | Errors, or a valid count |
| Agreement | `agree --review-a DIR --review-b DIR --out-dir …-local` | `agreement.json` (aggregate), `disagreements.csv` (for the adjudicator) |
| Export | `export --selection … --review DIR [--review DIR …] --audio-root … --out-dir …-local` | Gold, SL-13 runner manifests and provenance for each split |

**Selection.** Clips are drawn from the private SL-03 `manifest.jsonl`. Only
regular, present, validated, unreported recordings with a duration, a speaker
key and no exclusions qualify. The default is 30 clips from 30 distinct speaker
keys: 20 held-out and 10 development, balanced across short, medium and long
clips.

- Held-out clips come from the source test split first. They never use textual
  filler cues, and never come from a speaker listed in `--reserved` (the
  calibration clips and earlier inspected material).
- Development may fill up to half of each duration band with clips whose
  reference shows a filler or repetition.
- 10 clips are double-labelled; they are also the pause subset for #22.
- 3 single-labelled clips are chosen for the random audit.
- Aliases are random.

**Packets** need a complete private clearance record (start from
[`fixtures/pilot/clearance-template.json`](fixtures/pilot/clearance-template.json)).
A second reviewer receiving copies requires `reviewer_device_copies_permitted`.
The first reviewer gets every clip; the second gets only the double-labelled
clips. Packets contain the aliased audio and empty `clips.csv`, `events.csv` and
`transcripts.csv`, and never include recording IDs, the selection or audit flags.

**Transcripts are audio-first and independent.** Each reviewer writes their own
verbatim transcript as ordered segments
([template](manifests/annotation-transcripts-template.csv),
[demo](manifests/annotation-demo-transcripts.csv)). Each filled pause and each
unclear region is its own segment, naming its event; `SILENCE` stays
acoustic-only. The community reference is shown only after both submissions are
frozen. `validate` runs the SL-07 checks plus segment order, completeness and
transcript/event links.

**Agreement** is measured before adjudication and is symmetric between the two
reviewers:

- matching is one-to-one within each category, using the SL-08 collar
- both reviewers' unclear spans are masked from both sides
- unknown-time events are counted but never matched on time
- each category reports `2M / (A + B)` with its denominator, so small or
  undefined values stay visible

**Export.**

- A single-review clip needs one complete review, including explicit
  zero-event completion.
- A double-review clip needs two complete independent reviews plus a complete
  `adjudicated` review.
- Anything else is refused, or with `--allow-incomplete` it is exported as
  `in_progress`, which SL-08 skips.
- Gold is checked against the SL-08 loader in memory.
- The runner manifests reuse the same aliases, hashes and durations for every
  ASR condition.

Record protocol changes in [`pilot-protocol-changes.md`](pilot-protocol-changes.md)
and write the report from [`pilot-report-template.md`](pilot-report-template.md).
Test with:

```bash
python3 -m unittest discover -s benchmarks/scripts -p 'test_pilot_gold.py'
```

## SL-13 ASR batch runner

[`scripts/asr_batch_runner.py`](scripts/asr_batch_runner.py) runs one ASR
condition over a set of clips, repeatably and within a budget. It is
**offline by default** and has no way to reach the production API.

It records **transcripts and word timings only**. Filler classification is a
separate, versioned step, so ASR errors and classification errors can be
measured apart (SL-11).

```bash
# Synthetic fixture: no network, no cost. Rerunning skips finished clips.
python3 benchmarks/scripts/asr_batch_runner.py run --fixture v1

# Transcript-only predictions for the SL-08 harness (written inside the run folder)
python3 benchmarks/scripts/asr_batch_runner.py export-sl08 \
  --run-dir benchmarks/results/<run-id>-local

# Check inputs and preview the cost for a backend run; nothing is sent
python3 benchmarks/scripts/asr_batch_runner.py run \
  --config <private-config.json> --manifest <private-manifest.json> --estimate-only
```

**Inputs.** A config (see
[`fixtures/asr/example-backend-config.json`](fixtures/asr/example-backend-config.json))
pins the condition, adapter, backend revision, model, preprocessing, settings,
pricing and limits. A private manifest (see
[`fixtures/asr/example-manifest.json`](fixtures/asr/example-manifest.json); keep
the filled-in copy under the git-ignored `datasets/`) maps each clip alias to a
local file and its SHA-256. WAV durations are measured from the file. Other
formats need a hash-matched inventory duration, and clips whose length can't be
established are refused.

**Results** go to `results/<run-id>-local/` (git-ignored, owner-only files):

| File | Contents |
|---|---|
| `run.json` | Immutable provenance: runner version, config identity, clip aliases, hashes and durations |
| `attempts.jsonl` | Each attempt is recorded before it is sent, then its outcome: status, failure category, HTTP status, latency |
| `clips/<alias>.json` | The cleaned `{text, words}`, or a failure category |
| `summary.json` | Coverage, failure categories, attempts (including possibly billed), latency p50/p95, cost estimate |

The run ID is derived from the inputs. The same config and manifest resume the
same run, and any change starts a new one. On resume:

- clips that already succeeded are skipped
- failed clips are resubmitted only with `--retry-failed`
- timed-out or interrupted clips (which may have been billed) only with `--retry-uncertain`

Only one process can write to a run at a time. Logs contain aliases, statuses,
categories and timings only: never transcripts, paths, filenames or keys.

**Failure categories:**

| Category | When | Handling |
|---|---|---|
| `invalid_input` | Missing file, hash or duration mismatch | Rejected before sending |
| `connect_error` | Connection refused, DNS | Nothing sent; retried up to `max_retries` |
| `rate_limited` | 429 | Retried after `Retry-After` (at most 30 s) |
| `timeout`, `connection_lost` | No answer after sending | Uncertain, possibly billed; needs `--retry-uncertain` |
| `backend_5xx` | 5xx | Failed, possibly billed; not retried automatically |
| `client_error` | Other 4xx | Fix the input |
| `contract_error` | Invalid JSON or response shape | Failed |
| `auth_error`, `redirect_refused`, `tls_error` | 401/403, any redirect, TLS failure | The whole run stops |

**Cost.** Before anything is sent, the runner estimates a nominal cost (one
pass) and a worst case. The worst case counts every runner retry multiplied by
the backend's own OpenAI SDK retries (2 by default), plus attempts already made
when resuming. For example, three 30-second clips at $0.006 per minute come to
$0.009 nominal and $0.027 worst case. These are estimates, not a billing
guarantee.

The run is refused if the worst case exceeds the config cap or the
`--max-cost-usd` value, whichever is lower. Clip count, total duration and byte
limits are hard limits that no flag overrides. Requests are sent one at a time,
with no runner retries by default.

**Live runs are locked** until every one of these is true. The preflight lists
whatever is missing:

1. `contract_version` names the verified #9 contract (`pending-*` is refused).
2. `endpoint` is a local backend (`127.0.0.1`, `::1` or `localhost`) with path
   `/transcribe`. A staging host must be added to `APPROVED_STAGING_HOSTS` once
   a dedicated research backend exists. Proxies and redirects are never used.
3. That backend runs with **research credentials** (a separate OpenAI project)
   and the sanitised logging from #33. The runner can't check this; it is the
   operator's responsibility.
4. `pricing` has a source and was checked within 90 days.
5. For real recordings, `processing_rights` records who confirmed that the
   corpus terms allow sending audio to a third-party transcription provider,
   and when.
6. The command includes `--execute --max-cost-usd <cap>`.

A direct OpenAI adapter (needed for #17's prompted condition) is deliberately
not included yet. If #17 adds one, run an unprompted direct control so the
effect of the prompt isn't confused with the change of transport.

Test with:

```bash
python3 -m unittest discover -s benchmarks/scripts -p 'test_asr_batch_runner.py'
```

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
