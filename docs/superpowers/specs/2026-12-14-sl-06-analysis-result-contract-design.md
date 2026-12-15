# SL-06 Versioned Analysis Results and Mock UI Design

## Intent

Give the mobile results screen a stable, typed presentation contract and
fixture-backed examples so UI work can continue while backend and model choices
remain open.

## Goals

- Define a versioned result shape for transcript words and optional timestamps,
  filler events, pace windows, pause events, result status, and model provenance.
- Render filler events against transcript words only when their positions are
  known; keep unknown timing visible as unavailable rather than implying
  precision.
- Show explicit unavailable states for pace and pause data that the current
  live response does not provide.
- Provide normal, empty, and malformed fixtures and demonstrate them in the
  development-only results preview.
- Document how the existing `TranscriptResults` and filler map map to the new
  presentation contract.

## Non-goals

- Changing backend request/response behavior, authentication, storage, or
  logging.
- Changing speech recognition or filler/pace/pause algorithms.
- Adding timestamp-linked audio playback; that belongs to issue #25.
- Showing fabricated pace or pause values.

## Constraints

- Preserve the current recording hook and service contract.
- Keep fixture-only data in the development preview; production screens use
  live results only.
- Unknown timestamps and provenance remain explicit and do not enable seeking.
- Use existing React Native components, design tokens, and Node test harness;
  add no dependencies.

## Approaches

1. **Extend the backend `TranscriptResults` type (rejected).** This would couple
   the client presentation model to a live API contract and imply backend work
   not included in this ticket.
2. **Add a versioned UI-owned result model and adapter (selected).** Keep the
   backend response unchanged, normalize it at the presentation boundary, and
   use fixtures to exercise states that the backend does not currently return.
   This supports UI progress without claiming that pace or pauses are already
   available live.
3. **Add a new backend endpoint (rejected).** This expands the ticket into
   backend integration and blocks on a model/schema decision.

## Design

Add a focused analysis-result module under `components/practice` with a
`schemaVersion: 1`, explicit success/empty/error status, transcript words with
nullable start/end times, filler events associated with word indexes when
known, availability-tagged pace and pause data, and nullable provider/model
version fields. Include a small runtime shape guard at this presentation
boundary for fixtures and normalized view data; do not change the existing
transcription service's request/response validation.

Adapt the existing transcript and filler-map values into this model without
changing transcription or speech-engine behavior. Since the current response
does not supply pace, pause, or model-version metadata, map those values to
explicit unavailable/unknown states. Extend the existing results UI to show
filler positions only when word indexes are valid, and label unavailable
metrics plainly. Keep the current transcript display and existing loading,
retry, and submission-error behavior; do not duplicate the screens handled by
issues #3 and #4.

Add normal, empty, and malformed fixtures for the development preview and
tests. Document the adapter mapping and limitations in the analysis-result
module or its adjacent documentation. The malformed fixture must be rejected
by the runtime guard; no invalid event is rendered.

## Acceptance criteria

- A versioned typed result model covers transcript, word timing, filler events,
  pace, pauses, status, and source/model provenance.
- The current live values map to the model without changing the API or engine.
- The mock results view highlights a known filler position and clearly marks
  unavailable pace/pause/model details.
- Empty and malformed fixtures have explicit, safe UI/test behavior.
- Unknown or invalid timestamps never appear as precise values or seek actions.
- The ticket's existing issue #13 acceptance criteria are covered by focused
  fixture/render tests and a mock-to-live mapping note.
