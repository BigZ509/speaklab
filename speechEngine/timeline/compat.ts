/**
 * Compatibility between Speech Timeline v1 and existing formats. Nothing here
 * changes AnalysisResult v1, saved history (SL-14) or the live API.
 */
import {
  mapLiveAnalysisResult,
  type AnalysisResult,
  type FillerEvent,
} from '@/components/practice/analysis-result';
import type { FillerResults } from '@/components/practice/feedback';
import type { TranscriptResults } from '@/scripts/types/types';
import {
  SCORED_EVENT_TYPES,
  SPEECH_TIMELINE_SCHEMA_VERSION,
  type EventType,
  type Producer,
  type RecordingRef,
  type SpeechEvent,
  type SpeechTimeline,
  type Timing,
} from './speech-timeline';

export const LEGACY_FILLER_RULES_VERSION = 'fillers-ts-2026-11';

const ASR_PRODUCER_ID = 'asr';
const RULES_PRODUCER_ID = 'legacy-filler-rules';
const WORDS_LAYER_ID = 'words';

/**
 * Seconds -> integer milliseconds. Each boundary is rounded to the nearest ms;
 * a range that collapses (end <= start) becomes unknown rather than invented.
 * Out-of-range values are NOT clamped: the semantic validator rejects them.
 */
export function secondsToTiming(start: number | null, end: number | null): Timing {
  if (start === null || end === null) return { timeStatus: 'unknown', startMs: null, endMs: null };
  const startMs = Math.round(start * 1000);
  const endMs = Math.round(end * 1000);
  return endMs > startMs
    ? { timeStatus: 'known', startMs, endMs }
    : { timeStatus: 'unknown', startMs: null, endMs: null };
}

/**
 * Builds a timeline from today's /transcribe response and the legacy filler analyzer.
 * The recording reference must come from the recording itself (id, measured duration);
 * it is never derived from the transcript. Filler evidence is matched by the existing
 * SL-06 adapter before any rounding, so ambiguous occurrences keep no word ids.
 */
export function timelineFromLiveTranscript(
  transcript: TranscriptResults,
  fillerResults: FillerResults | null,
  { analysisId, recording, asr }: {
    analysisId: string;
    recording: RecordingRef;
    asr?: Partial<Pick<Producer, 'provider' | 'model' | 'modelVersion' | 'configVersion'>>;
  },
): SpeechTimeline {
  const legacy = mapLiveAnalysisResult(transcript, fillerResults);
  const words = legacy.transcript.words.map((word, index) => ({
    id: `w${index + 1}`,
    text: word.word,
    ...secondsToTiming(word.start, word.end),
    confidence: null,
  }));

  const events: SpeechEvent[] = legacy.fillerEvents.map((filler, index) => ({
    id: `e${index + 1}`,
    type: 'FILLER_CANDIDATE',
    text: filler.phrase,
    producerId: RULES_PRODUCER_ID,
    basis: 'derived-rule',
    sourceLayerIds: [WORDS_LAYER_ID],
    wordIds: wordIdsFor(filler, words),
    ...secondsToTiming(filler.start, filler.end),
    confidence: null,
    conflictIds: [],
  }));

  return {
    schemaVersion: SPEECH_TIMELINE_SCHEMA_VERSION,
    analysisId,
    recording,
    producers: [
      {
        producerId: ASR_PRODUCER_ID,
        kind: 'asr',
        provider: asr?.provider ?? null,
        model: asr?.model ?? null,
        modelVersion: asr?.modelVersion ?? null,
        configVersion: asr?.configVersion ?? null,
      },
      {
        producerId: RULES_PRODUCER_ID,
        kind: 'event-detector',
        provider: 'speaklab',
        model: 'speechEngine/fillers',
        modelVersion: LEGACY_FILLER_RULES_VERSION,
        configVersion: null,
      },
    ],
    transcript: { status: 'available', layerId: WORDS_LAYER_ID, producerId: ASR_PRODUCER_ID, text: legacy.transcript.text, words },
    speech: { status: 'unavailable', reason: 'The live API does not run voice-activity detection.' },
    events,
    alignment: { status: 'unavailable', reason: 'No speech layer to align against.' },
  };
}

function wordIdsFor(filler: FillerEvent, words: { id: string }[]): string[] {
  if (filler.startWordIndex === null || filler.endWordIndex === null) return [];
  return words.slice(filler.startWordIndex, filler.endWordIndex + 1).map(w => w.id);
}

/** Types the current results screen shows as filler words. */
const FILLER_LIKE: readonly EventType[] = ['FILLER_CANDIDATE', 'FILLED_PAUSE', 'CONTEXTUAL_FILLER'];

/**
 * Projects a timeline onto AnalysisResult v1 for the existing screens and history.
 * Lossy by design: sub-millisecond timing, VAD, conflicts, confidences and
 * non-filler events are not part of v1. Pauses stay unavailable until SL-15.
 */
export function analysisResultFromTimeline(timeline: SpeechTimeline): AnalysisResult {
  const transcript = timeline.transcript;
  const asr = transcript.status === 'available'
    ? timeline.producers.find(p => p.producerId === transcript.producerId)
    : undefined;
  const source = { provider: asr?.provider ?? null, model: asr?.model ?? null, modelVersion: asr?.modelVersion ?? null };
  const pace = { status: 'unavailable' as const, reason: 'Not provided by the current API.' };
  const pauses = { status: 'unavailable' as const, reason: 'Not provided by the current API.' };

  if (transcript.status !== 'available') {
    return {
      schemaVersion: 1, status: 'error', source,
      transcript: { text: '', words: [] }, fillerEvents: [], pace, pauses,
      errorMessage: transcript.reason,
    };
  }

  const { text, words } = transcript;
  const isEmpty = !text.trim() && words.length === 0;
  const indexOf = new Map(words.map((w, i) => [w.id, i]));
  const seconds = (ms: number | null) => (ms === null ? null : ms / 1000);

  const fillerEvents: FillerEvent[] = timeline.events
    .filter(event => FILLER_LIKE.includes(event.type))
    .map(event => {
      const first = event.wordIds.length > 0 ? indexOf.get(event.wordIds[0]) ?? null : null;
      const last = event.wordIds.length > 0 ? indexOf.get(event.wordIds[event.wordIds.length - 1]) ?? null : null;
      return {
        phrase: event.text ?? event.type.toLowerCase(),
        startWordIndex: first,
        endWordIndex: last,
        start: seconds(event.startMs),
        end: seconds(event.endMs),
      };
    })
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity)
      || (a.startWordIndex ?? Infinity) - (b.startWordIndex ?? Infinity));

  return {
    schemaVersion: 1,
    status: isEmpty ? 'empty' : 'success',
    source,
    transcript: {
      text,
      words: isEmpty ? [] : words.map(w => ({ word: w.text, start: seconds(w.startMs), end: seconds(w.endMs) })),
    },
    fillerEvents: isEmpty ? [] : fillerEvents,
    pace,
    pauses,
  };
}

/**
 * Projects a timeline onto one clip of the SL-08 evaluation harness's prediction
 * format. Only the five benchmark labels are scored; FILLER_CANDIDATE and PAUSE
 * are left out because they are not benchmark-equivalent.
 */
export function sl08PredictionClip(timeline: SpeechTimeline, clipAlias: string) {
  const scored = new Set<EventType>(SCORED_EVENT_TYPES);
  return {
    clip_alias: clipAlias,
    hypothesis_transcript: timeline.transcript.status === 'available' ? timeline.transcript.text : '',
    events: timeline.events
      .filter(event => scored.has(event.type))
      .map(event => ({
        event_id: event.id,
        start_ms: event.startMs,
        end_ms: event.endMs,
        time_status: event.timeStatus,
        label: event.type,
      })),
  };
}
