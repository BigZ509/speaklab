/**
 * Evidence model (SL-18): the speech events a user can inspect and play back,
 * built from either source the app has today:
 * - an SL-16 Speech Timeline (fixtures now, the backend later), or
 * - an SL-06 AnalysisResult v1 (live results and saved history).
 *
 * Pure data only. Playback state, selection and copy live elsewhere
 * (evidence-playback.ts, evidence-format.ts).
 */
import { isAnalysisResult } from '../analysis-result';
import { secondsToTiming } from '@/speechEngine/timeline/compat';
import {
  validateSpeechTimelineSemantics,
  type EventType,
  type Producer,
  type SpeechTimeline,
  type Timing,
} from '@/speechEngine/timeline/speech-timeline';

export type EvidenceKind = 'filler' | 'repetition' | 'pause';

/** What kind of claim an item is. Never "measured": timestamps are model estimates. */
export type EvidenceBasis = 'model-prediction' | 'derived-rule' | 'unknown';

export type EvidenceItem = {
  /** Unique within one model; scoped to the analysis it came from. */
  id: string;
  kind: EvidenceKind;
  /** The source label, e.g. FILLED_PAUSE, or LEGACY_FILLER for the v1 rule analyzer. */
  sourceType: EventType | 'LEGACY_FILLER' | 'LEGACY_PAUSE';
  /** Surface text as transcribed ("Um,"), or null for acoustic events such as pauses. */
  text: string | null;
  /** Integer ms on the recording clock, or unknown. */
  timing: Timing;
  basis: EvidenceBasis;
  /** True for rule matches that may be ordinary uses of a word (e.g. "like"). */
  candidate: boolean;
  /** The detector that produced the item, when known. Not necessarily the transcription model. */
  producer: Producer | null;
  /** 0..1, or null when not provided. 0 is a real value. */
  confidence: number | null;
  /** SL-16 alignment conflicts on the item's evidence words. */
  conflictCount: number;
  /** Transcript word positions this item is based on. */
  wordIndexes: number[];
};

export type EvidenceModel =
  | {
      status: 'ready';
      items: EvidenceItem[];
      /** Recording length from the source, or null when the source doesn't state it (v1 results). */
      durationMs: number | null;
    }
  | { status: 'invalid'; reason: string };

const KIND_BY_EVENT_TYPE: Partial<Record<EventType, EvidenceKind>> = {
  FILLED_PAUSE: 'filler',
  CONTEXTUAL_FILLER: 'filler',
  FILLER_CANDIDATE: 'filler',
  REPETITION: 'repetition',
  PAUSE: 'pause',
  // RESTART and DISCOURSE_MARKER are deliberately not shown in this view (SL-18 scope).
};

/** Builds evidence from an SL-16 timeline that has already passed the JSON Schema. */
export function evidenceFromTimeline(timeline: SpeechTimeline): EvidenceModel {
  const errors = validateSpeechTimelineSemantics(timeline);
  if (errors.length > 0) return { status: 'invalid', reason: errors[0] };

  const producers = new Map(timeline.producers.map(p => [p.producerId, p]));
  const wordIndex = new Map(
    timeline.transcript.status === 'available' ? timeline.transcript.words.map((w, i) => [w.id, i]) : [],
  );

  const items: EvidenceItem[] = [];
  for (const event of timeline.events) {
    const kind = KIND_BY_EVENT_TYPE[event.type];
    if (!kind) continue;
    items.push({
      id: event.id,
      kind,
      sourceType: event.type,
      text: event.text,
      timing: toTiming(event),
      basis: event.basis,
      candidate: event.type === 'FILLER_CANDIDATE',
      producer: producers.get(event.producerId) ?? null,
      confidence: event.confidence,
      conflictCount: event.conflictIds.length,
      wordIndexes: event.wordIds.map(id => wordIndex.get(id)).filter((i): i is number => i !== undefined),
    });
  }
  return { status: 'ready', items: sortChronologically(items), durationMs: timeline.recording.durationMs };
}

/**
 * Builds evidence from an AnalysisResult v1. An invalid result is rejected as a whole,
 * matching AnalysisResultView. v1 fillers come from the rule-based analyzer, so they
 * are candidates; v1 does not say which detector produced pauses.
 */
export function evidenceFromAnalysisResult(result: unknown): EvidenceModel {
  if (!isAnalysisResult(result)) return { status: 'invalid', reason: 'These results could not be displayed.' };
  if (result.status !== 'success') return { status: 'ready', items: [], durationMs: null };

  const fillers: EvidenceItem[] = result.fillerEvents.map((event, i) => ({
    id: `filler-${i + 1}`,
    kind: 'filler',
    sourceType: 'LEGACY_FILLER',
    text: event.phrase,
    timing: secondsToTiming(event.start, event.end),
    basis: 'derived-rule',
    candidate: true,
    producer: null,
    confidence: null,
    conflictCount: 0,
    wordIndexes: event.startWordIndex === null || event.endWordIndex === null
      ? []
      : range(event.startWordIndex, event.endWordIndex),
  }));

  const pauses: EvidenceItem[] = result.pauses.status === 'available'
    ? result.pauses.values.map((pause, i) => ({
        id: `pause-${i + 1}`,
        kind: 'pause',
        sourceType: 'LEGACY_PAUSE',
        text: null,
        timing: secondsToTiming(pause.start, pause.end),
        basis: 'unknown',
        candidate: false,
        producer: null,
        confidence: pause.confidence,
        conflictCount: 0,
        wordIndexes: [],
      }))
    : [];

  return { status: 'ready', items: sortChronologically([...fillers, ...pauses]), durationMs: null };
}

/** Known start time first (stable for ties), unknown timing last in source order. */
export function sortChronologically(items: readonly EvidenceItem[]): EvidenceItem[] {
  return items
    .map((item, order) => ({ item, order }))
    .sort((a, b) => startOrInfinity(a.item) - startOrInfinity(b.item) || a.order - b.order)
    .map(({ item }) => item);
}

const startOrInfinity = (item: EvidenceItem) => (item.timing.timeStatus === 'known' ? item.timing.startMs : Infinity);

function toTiming(event: Timing): Timing {
  return event.timeStatus === 'known'
    ? { timeStatus: 'known', startMs: event.startMs, endMs: event.endMs }
    : { timeStatus: 'unknown', startMs: null, endMs: null };
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
