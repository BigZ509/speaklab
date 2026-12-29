# Analysis Result v1: Live API Mapping

The practice UI uses `AnalysisResult` v1 as its presentation shape. The adapter
in `components/practice/analysis-result.ts` maps the existing transcription
response and filler analyzer output into that shape without changing the
request, backend response, or analysis rules.

| Current value | Result v1 mapping |
| --- | --- |
| `TranscriptResults.text` | Preserve nonblank text verbatim. If blank, join the available words with spaces. |
| `TranscriptResults.words[].word` | `transcript.words[].word` |
| `TranscriptResults.words[].start` / `end` | Word timing in seconds; negative, non-finite, reversed, or zero-duration ranges become `null` |
| `fillerAnalyzer()` phrase-to-occurrence map | `fillerEvents[]` in chronological order, with unknown times last |
| No readable text or words | `status: 'empty'` with no filler card or events |
| Other successful transcript responses | `status: 'success'` |
| `pace()` sections, measured on the device from word times | `status: 'available'` with 3 to 6 sections, or `'unavailable'` when the answer has fewer than 15 words |
| Current pause data | `status: 'unavailable'`; `pauseCandidates()` exists for the engine but is not shown until #22 checks its accuracy |
| Provider, model, and model version | `null`; the current response does not include model provenance |
| Submission/loading failures | Continue through the existing `SubmissionState` and retry path; the adapter does not intercept them |

## Matching fillers to transcript words

The analyzer copies start and end values directly from the words. The adapter
matches the full phrase and both original boundaries before normalizing timing.
When several identical spans share a boundary pair, it pairs them in transcript
order only if the number of matches equals the number of occurrences. Otherwise
it leaves the indexes unknown. Zero-duration spans can identify words but do
not provide usable timing.

The UI compares words in order, ignoring case, surrounding punctuation, and
whitespace differences. It highlights slices of the original text so formatting
is preserved. If tokens differ in count or content, the UI displays the original
transcript without highlights and keeps the filler list.

## Unknown values and validation

An unknown time range is represented by `start: null` and `end: null`. A filler
event can still highlight transcript words when valid word indexes are known,
but it displays “Timing unavailable” and has no seek action. `isAnalysisResult`
guards the view boundary and rejects malformed times, out-of-range word indexes,
and invalid status or availability shapes; invalid result data displays a safe
fallback instead of event details.

`components/practice/analysis-result-fixtures.ts` contains labeled development
examples for a successful result, an empty result, and a deliberately malformed
result. The production recording screen imports only the live adapter and view;
it does not import the fixtures. In the preview, “Practice again” switches to
a simulated recording at 00:00. The live action starts the recorder.
