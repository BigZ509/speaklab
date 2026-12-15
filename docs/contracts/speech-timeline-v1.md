# Speech Timeline v1 contract (SL-16)

Status: **proposed — awaiting API and mobile contract review** (see [Sign-off](#contract-review-sign-off)).
Issue: [#23](https://github.com/BigZ509/speaklab/issues/23).

The speech timeline puts ASR words, voice-activity (VAD) speech intervals and
derived speech events on **one recording clock**, and records which producer
(model, rule set and configuration) created each of them. It is the payload the
API and the mobile app will exchange once the backend produces it. The current
`AnalysisResult` v1 screens and saved history keep working unchanged.

| Artifact | Path |
|---|---|
| JSON Schema (structure; draft-07) | `contracts/speech-timeline/v1/speech-timeline.schema.json` (`$id` `urn:speaklab:speech-timeline:v1`) |
| Valid fixtures | `contracts/speech-timeline/v1/fixtures/*.json` |
| Invalid fixtures + expected rejections | `contracts/speech-timeline/v1/fixtures/invalid/` (`manifest.json`) |
| TypeScript types, semantic validator | `speechEngine/timeline/speech-timeline.ts` |
| Conflict detection | `speechEngine/timeline/alignment.ts` |
| Compatibility (live API, AnalysisResult v1, SL-08) | `speechEngine/timeline/compat.ts` |
| Tests | `scripts/speech-timeline.test.cjs` |

All fixtures are synthetic. No real audio, transcripts or source-corpus ids.

## Clock and intervals

- Time zero is the **start of the original, untrimmed recording**. A producer
  that trims, resamples or chunks audio must map its times back to this clock.
- Times are **integer milliseconds**. Known intervals are half-open
  `[startMs, endMs)` with `0 <= startMs < endMs <= recording.durationMs`.
  Touching intervals (`a.endMs === b.startMs`) do not overlap.
- Unknown timing is `timeStatus: "unknown"` with `startMs` and `endMs` both
  `null`. It is never encoded as `0`. An unknown-time item can still be
  highlighted through its evidence words, but cannot be seeked to.
- Out-of-range or reversed times are **rejected, not clamped**.

## Shape

```text
SpeechTimeline
├─ schemaVersion: 1
├─ analysisId            one analysis run; all other ids are scoped to it
├─ recording             recordingId, durationMs, mimeType?, createdAt?, sha256?
├─ producers[]           producerId, kind (asr | vad | event-detector),
│                        provider, model, modelVersion, configVersion (null when unknown)
├─ transcript            available: layerId, producerId (asr), text (verbatim), words[]
│                        | unavailable: reason
├─ speech                available: layerId, producerId (vad), coverage, intervals[]
│                        | unavailable: reason
├─ events[]              id, type, text, producerId, basis, sourceLayerIds[],
│                        wordIds[], timing, confidence, conflictIds[]
└─ alignment             available: policyVersion, toleranceMs, layer ids, conflicts[]
                         | unavailable: reason
```

- **Recording.** `recordingId` is stable for this audio across retries and
  re-analysis and is supplied by whoever owns the recording. `durationMs` is
  measured from the audio, **never** taken from the last word (that would lose
  trailing silence and break empty clips). An empty clip has a positive
  duration and no words.
- **Ids.** `analysisId` identifies one run. Layer, word, interval, event and
  conflict ids are unique within their collection and only meaningful within
  that run, so re-analysing a recording cannot silently change what an old
  evidence link points at.
- **Confidence** is `0..1`, or `null` when the producer gives none. `null`
  means unknown; `0` is a real value.
- **Events.** `wordIds` lists evidence words in transcript order (empty for
  acoustic events such as `PAUSE`, or when a match is ambiguous).
  `sourceLayerIds` names the layers the event was derived from, so the same
  rule run over gold and ASR transcripts can be compared (SL-11). `conflictIds`
  lists exactly the alignment conflicts on the event's evidence words.
  Uncertainty is carried by `confidence`, `timeStatus` and `conflictIds` — there
  is no separate flag list to drift out of sync with them.

## Measured facts vs. inferred interpretation

| Category | What it covers | Where it lives |
|---|---|---|
| **Recording facts** | Recording identity, measured duration, verified metadata (MIME type, digest) | `recording` |
| **Predictions** | ASR words and their timestamps, VAD speech intervals, model-predicted events, confidences — *estimates*, even when written as exact integers | `transcript`, `speech`, `events` with `basis: "model-prediction"` |
| **Derived observations** | Values computed from predictions under a named, versioned rule: rule-detected events, pauses from gaps, word/VAD overlaps | `events` with `basis: "derived-rule"`, `alignment` |
| **Coaching interpretation** | "You sounded hesitant here", "this pause hurt clarity" | **Not in the timeline.** A future feedback layer must reference event ids as its evidence, keep their uncertainty, and add no new facts |

Word and VAD timestamps are predictions, not measurements. Only the recording
itself is measured.

## Conflict policy: word timestamp inside VAD silence

**Provisional (policy `overlap-v1-pilot`), diagnostic only.** SL-15 (#22) is
the decision gate for how VAD and ASR timing combine; this policy does not
pre-empt it.

1. Both raw predictions are kept exactly as produced. Nothing is moved,
   trimmed, merged or deleted in the payload.
2. Non-speech gaps are the VAD `coverage` minus the union of speech intervals
   (overlapping or touching intervals are merged for this calculation only).
3. A conflict is recorded for each (word, gap) intersection whose overlap is
   **greater than `toleranceMs`**, or that **contains the whole word** (so a
   40 ms word entirely inside silence is not hidden by a 50 ms tolerance).
4. Each conflict stores `wordId`, the gap, `overlapMs` and `wordDurationMs`, so
   proportional rules can be evaluated later from the same payload.
5. The payload states `policyVersion` and `toleranceMs`; the validator recomputes
   conflicts from them and rejects a payload whose conflicts don't match.

| Case | v1 behaviour |
|---|---|
| Known word, VAD available | Intersect the word with each non-speech gap |
| Overlapping or touching speech intervals | Merged for the calculation; originals preserved |
| Leading and trailing silence | Included, within `coverage` |
| VAD available but found no speech | The whole `coverage` is non-speech |
| VAD unavailable, or outside `coverage` | No claim about silence; no conflicts |
| Word with unknown or zero-length timing | Not assessable; no conflict |
| Word spanning several gaps | One conflict per qualifying gap |
| Word touching a gap boundary | Zero overlap; no conflict |

**What consumers may do now:** show the conflict as uncertainty (for example a
"timing uncertain" marker in #25's timeline). **Deferred to SL-15:** choosing
which source wins, excluding contested regions from pause metrics, and any
coaching based on contested regions. Those will be separately versioned
consumer decisions.

`PILOT_ALIGNMENT_POLICY.toleranceMs = 50` is a starting point, unrelated to the
250 ms event-matching collar in the annotation guidelines.

## Event types and benchmark mapping

| Timeline `type` | Meaning | SL-05 guideline / SL-08 scoring |
|---|---|---|
| `FILLED_PAUSE` | Non-lexical uh/um/er | Same label; headline score |
| `REPETITION` | Abandoned repeated word/phrase; evidence is the reparandum only | Same label |
| `RESTART` | Abandoned fragment; evidence is the reparandum only | Same label |
| `DISCOURSE_MARKER` | Pragmatic/structuring use (well, so) | Same label |
| `CONTEXTUAL_FILLER` | like / you know / I mean, passing the guideline tests | Same label |
| `FILLER_CANDIDATE` | Output of the legacy rule-based analyzer (`speechEngine/fillers.ts`), which mixes clear fillers with ambiguous words | **Not scored** — never promoted to `FILLED_PAUSE` automatically |
| `PAUSE` | A pause interpretation derived from named evidence (e.g. a VAD gap) | Not scored. Guideline `SILENCE` is a separate *human* acoustic label |

`NORMAL_WORD`, `SILENCE` and `UNCLEAR` are human reference labels. Gold
annotations stay in the benchmark manifests for v1; the absence of a detected
event never means `NORMAL_WORD`. Supporting human annotation layers (including
`UNCLEAR` spans) would be an additive change.

`sl08PredictionClip(timeline, alias)` projects a timeline to the SL-08 harness
format (scored labels only); the tests run the result through
`eval_speech.load_inputs`.

## Validation

1. **Structure — JSON Schema** (draft-07; tests use `ajv` 6, a dev dependency).
   Enforces types, integer ms, the known/unknown timing shapes, enums and
   required fields.
2. **Semantics — `validateSpeechTimelineSemantics`**, which the schema cannot express:
   - unique ids per collection; producer references exist and have the right kind
   - every known interval inside `[0, durationMs]` with `startMs < endMs`;
     speech intervals inside `coverage`; known words and intervals in time order
   - `sourceLayerIds` and `wordIds` resolve; evidence words in transcript order
     and the transcript layer listed as a source
   - conflicts equal what the stated policy computes; each event's
     `conflictIds` lists exactly the conflicts on its words

Run both at a trust boundary. The semantic validator assumes the schema passed
and is **not** a full guard for arbitrary network input on its own. `ajv` is
not shipped in the mobile runtime; if the app later validates timelines from the
network, it needs a structural guard as well.

The backend (separate repository) should validate against the same schema
(`$id` above, pinned to a Git revision of this repository), run the same
fixture set — valid fixtures must pass, each file in `fixtures/invalid` must be
rejected by the layer named in `manifest.json` — and implement the semantic
rules listed here.

## Versioning and compatibility

- `schemaVersion` is an integer (`1`), consistent with `AnalysisResult` v1.
- **Additive changes** (new optional fields, new layers) keep `schemaVersion: 1`.
  v1 readers **must ignore unknown properties**; the schema allows them.
- **Breaking changes** (renamed or removed fields, changed meaning, new required
  fields) increment `schemaVersion` and add a new `contracts/speech-timeline/vN`
  directory. Readers reject a `schemaVersion` they don't know.
- Adding an event `type` is breaking for strict readers and needs a version bump.

## Migration

Nothing existing changes:

- `AnalysisResult` v1, `mapLiveAnalysisResult` and the results screen are untouched.
- Saved interview history (SL-14) stores `AnalysisResult` v1 and keeps loading
  as before; no storage migration.
- The live `/transcribe` response is unchanged.

Compatibility functions in `speechEngine/timeline/compat.ts`:

- `timelineFromLiveTranscript(transcript, fillers, { analysisId, recording })`
  converts today's response. The caller **must** supply the recording reference
  (id and measured duration). Filler evidence is matched by the existing SL-06
  adapter *before* rounding, so ambiguous occurrences keep no word ids. Seconds
  become milliseconds with `Math.round` per boundary; a range that collapses
  becomes unknown. Legacy detections are `FILLER_CANDIDATE` events from the
  `legacy-filler-rules` producer.
- `analysisResultFromTimeline(timeline)` projects back to `AnalysisResult` v1.
  It is deliberately lossy (sub-millisecond precision, VAD, conflicts,
  confidences and non-filler events are not part of v1). Tests check that
  live → timeline → v1 equals today's `mapLiveAnalysisResult` output.

When the backend starts returning timelines, the app can derive the v1 result
with `analysisResultFromTimeline` and keep its screens and history as they are.

## Provisional decisions to revisit

| Decision | Revisit when |
|---|---|
| Conflict trigger: overlap > 50 ms or whole word inside a gap | SL-15 (#22) reports VAD vs ASR timing accuracy |
| Contested regions are flagged only; no metric exclusion or winner | SL-15 (#22) |
| Legacy analyzer output is `FILLER_CANDIDATE`, not benchmark labels | SL-11 (#18) separates recognition errors from classification errors |
| Gold annotations stay in benchmark manifests | A need arises to ship human layers with analyses |
| Recording id and measured duration come from the recording owner (backend upload or app) | SL-12 (#19) session persistence defines who owns recording identity, especially for web recordings |

## Example payload (conflicting alignment)

From `contracts/speech-timeline/v1/fixtures/vad-conflict.json`. The ASR places
"Um." at 800–1000 ms, while the VAD reports no speech between 700 and 1100 ms.
Both predictions are kept; the conflict is recorded and referenced by the event.

```json
{
  "schemaVersion": 1,
  "analysisId": "demo-run-conflict",
  "recording": { "recordingId": "demo-rec-conflict", "durationMs": 2000, "mimeType": "audio/mp4", "createdAt": null, "sha256": null },
  "producers": [
    { "producerId": "asr-1", "kind": "asr", "provider": "synthetic", "model": "demo-asr", "modelVersion": "1", "configVersion": "pilot-1" },
    { "producerId": "vad-1", "kind": "vad", "provider": "synthetic", "model": "demo-vad", "modelVersion": "1", "configVersion": "pilot-1" },
    { "producerId": "events-1", "kind": "event-detector", "provider": "synthetic", "model": "demo-events", "modelVersion": "1", "configVersion": "pilot-1" }
  ],
  "transcript": {
    "status": "available", "layerId": "words-1", "producerId": "asr-1", "text": "Um. Okay.",
    "words": [
      { "id": "w1", "text": "Um.", "timeStatus": "known", "startMs": 800, "endMs": 1000, "confidence": 0.61 },
      { "id": "w2", "text": "Okay.", "timeStatus": "known", "startMs": 1150, "endMs": 1950, "confidence": 0.95 }
    ]
  },
  "speech": {
    "status": "available", "layerId": "speech-1", "producerId": "vad-1",
    "coverage": { "startMs": 0, "endMs": 2000 },
    "intervals": [
      { "id": "s1", "startMs": 0, "endMs": 700, "confidence": 0.91 },
      { "id": "s2", "startMs": 1100, "endMs": 1900, "confidence": 0.94 }
    ]
  },
  "events": [
    {
      "id": "e1", "type": "FILLED_PAUSE", "text": "Um.", "producerId": "events-1", "basis": "model-prediction",
      "sourceLayerIds": ["words-1"], "wordIds": ["w1"],
      "timeStatus": "known", "startMs": 800, "endMs": 1000, "confidence": 0.55, "conflictIds": ["c1"]
    }
  ],
  "alignment": {
    "status": "available", "policyVersion": "overlap-v1-pilot", "toleranceMs": 50,
    "transcriptLayerId": "words-1", "speechLayerId": "speech-1",
    "conflicts": [
      { "id": "c1", "kind": "word-in-vad-silence", "wordId": "w1", "gapStartMs": 700, "gapEndMs": 1100, "overlapMs": 200, "wordDurationMs": 200 }
    ]
  }
}
```

"Okay." overlaps the trailing gap (1900–2000 ms) by exactly 50 ms, which does
not exceed the tolerance, so it is not a conflict.

## Contract review sign-off

The ticket is done when API and mobile reviewers approve **this version** of the
example payload and fixtures.

| Role | Reviewer | Fixture revision | Decision | Date |
|---|---|---|---|---|
| API / backend | | | | |
| Mobile | | | | |
