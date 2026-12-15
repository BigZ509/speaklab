/**
 * Speech Timeline v1 (SL-16): one recording clock for word predictions,
 * voice-activity (VAD) speech intervals and derived speech events, with the
 * producer of every layer recorded.
 *
 * The JSON Schema in contracts/speech-timeline/v1 checks structure.
 * `validateSpeechTimelineSemantics` checks what the schema cannot: references,
 * bounds, ordering and conflict consistency. Use both at a trust boundary.
 * Contract and rationale: docs/contracts/speech-timeline-v1.md.
 */
import { detectVadConflicts, type AlignmentPolicy, type VadConflict } from './alignment';

export const SPEECH_TIMELINE_SCHEMA_VERSION = 1;

/** Half-open interval [startMs, endMs) in integer milliseconds from the start of the original audio. */
export type KnownTiming = { timeStatus: 'known'; startMs: number; endMs: number };
export type UnknownTiming = { timeStatus: 'unknown'; startMs: null; endMs: null };
export type Timing = KnownTiming | UnknownTiming;

/** 0..1, or null when the producer gives none. Null is "unknown", never "zero". */
export type Confidence = number | null;

export type Unavailable = { status: 'unavailable'; reason: string };

export type RecordingRef = {
  /** Stable for this audio across retries and re-analysis. Opaque; never a source-corpus id. */
  recordingId: string;
  /** Measured from the audio itself, never inferred from the last word. */
  durationMs: number;
  mimeType?: string | null;
  createdAt?: string | null;
  sha256?: string | null;
};

export type ProducerKind = 'asr' | 'vad' | 'event-detector';

export type Producer = {
  producerId: string;
  kind: ProducerKind;
  provider: string | null;
  model: string | null;
  modelVersion: string | null;
  configVersion: string | null;
};

export type TimelineWord = Timing & { id: string; text: string; confidence: Confidence };

export type TranscriptLayer =
  | { status: 'available'; layerId: string; producerId: string; text: string; words: TimelineWord[] }
  | Unavailable;

export type SpeechInterval = { id: string; startMs: number; endMs: number; confidence: Confidence };

export type SpeechLayer =
  | {
      status: 'available';
      layerId: string;
      producerId: string;
      /** The part of the recording the VAD examined. Outside it, nothing is claimed about silence. */
      coverage: { startMs: number; endMs: number };
      intervals: SpeechInterval[];
    }
  | Unavailable;

/**
 * Event labels. The first five match the SL-05 annotation guidelines and SL-08 scoring.
 * FILLER_CANDIDATE is the legacy rule-based filler detector's output, which is not
 * benchmark-equivalent. PAUSE is a pause interpretation derived from identified evidence.
 */
export const SCORED_EVENT_TYPES = [
  'FILLED_PAUSE',
  'REPETITION',
  'RESTART',
  'DISCOURSE_MARKER',
  'CONTEXTUAL_FILLER',
] as const;
export const EVENT_TYPES = [...SCORED_EVENT_TYPES, 'FILLER_CANDIDATE', 'PAUSE'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type SpeechEvent = Timing & {
  id: string;
  type: EventType;
  /** Surface text as heard or transcribed (e.g. "Um,"), or null for purely acoustic events. */
  text: string | null;
  producerId: string;
  basis: 'model-prediction' | 'derived-rule';
  /** Layers this event was derived from. */
  sourceLayerIds: string[];
  /** Evidence words in transcript order; empty for acoustic events or unmatched occurrences. */
  wordIds: string[];
  confidence: Confidence;
  /** Every alignment conflict on this event's evidence words. */
  conflictIds: string[];
};

export type AlignmentLayer =
  | {
      status: 'available';
      policyVersion: string;
      toleranceMs: number;
      transcriptLayerId: string;
      speechLayerId: string;
      conflicts: VadConflict[];
    }
  | Unavailable;

export type SpeechTimeline = {
  schemaVersion: typeof SPEECH_TIMELINE_SCHEMA_VERSION;
  /** One analysis run. Layer, word, event and conflict ids are only meaningful within it. */
  analysisId: string;
  recording: RecordingRef;
  producers: Producer[];
  transcript: TranscriptLayer;
  speech: SpeechLayer;
  events: SpeechEvent[];
  alignment: AlignmentLayer;
};

const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/**
 * Cross-field rules the JSON Schema cannot express. Assumes the payload already
 * passed the schema; returns human-readable errors (empty when valid).
 */
export function validateSpeechTimelineSemantics(timeline: SpeechTimeline): string[] {
  const errors: string[] = [];
  const { durationMs } = timeline.recording;

  const checkSpan = (where: string, startMs: number, endMs: number, limitStart = 0, limitEnd = durationMs) => {
    if (!(isInt(startMs) && isInt(endMs) && limitStart <= startMs && startMs < endMs && endMs <= limitEnd)) {
      errors.push(`${where}: must satisfy ${limitStart} <= startMs < endMs <= ${limitEnd}`);
    }
  };
  const checkUnique = (where: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`${where}: duplicate id "${id}"`);
      seen.add(id);
    }
  };

  // Producers
  checkUnique('producers', timeline.producers.map(p => p.producerId));
  const producerKind = new Map(timeline.producers.map(p => [p.producerId, p.kind]));
  const checkProducer = (where: string, producerId: string, kinds: ProducerKind[]) => {
    const kind = producerKind.get(producerId);
    if (kind === undefined) errors.push(`${where}: unknown producerId "${producerId}"`);
    else if (!kinds.includes(kind)) errors.push(`${where}: producer "${producerId}" is ${kind}, expected ${kinds.join(' or ')}`);
  };

  // Layers
  const { transcript, speech, alignment } = timeline;
  const layerIds = [
    ...(transcript.status === 'available' ? [transcript.layerId] : []),
    ...(speech.status === 'available' ? [speech.layerId] : []),
  ];
  checkUnique('layers', layerIds);

  const wordIndex = new Map<string, number>();
  if (transcript.status === 'available') {
    checkProducer('transcript', transcript.producerId, ['asr']);
    checkUnique('transcript.words', transcript.words.map(w => w.id));
    transcript.words.forEach((word, index) => wordIndex.set(word.id, index));
    let previousStart = -1;
    transcript.words.forEach((word, i) => {
      if (word.timeStatus !== 'known') return;
      checkSpan(`transcript.words[${i}]`, word.startMs, word.endMs);
      if (word.startMs < previousStart) errors.push(`transcript.words[${i}]: known words must be in time order`);
      previousStart = word.startMs;
    });
    if (transcript.words.length > 0 && !transcript.text.trim()) {
      errors.push('transcript.text: must not be blank when words are present');
    }
  }

  if (speech.status === 'available') {
    checkProducer('speech', speech.producerId, ['vad']);
    checkSpan('speech.coverage', speech.coverage.startMs, speech.coverage.endMs);
    checkUnique('speech.intervals', speech.intervals.map(s => s.id));
    let previousStart = -1;
    speech.intervals.forEach((interval, i) => {
      checkSpan(`speech.intervals[${i}]`, interval.startMs, interval.endMs, speech.coverage.startMs, speech.coverage.endMs);
      if (interval.startMs < previousStart) errors.push(`speech.intervals[${i}]: intervals must be in time order`);
      previousStart = interval.startMs;
    });
  }

  // Alignment conflicts must be exactly what the stated policy produces.
  const conflictWord = new Map<string, string>();
  if (alignment.status === 'available') {
    if (transcript.status !== 'available' || speech.status !== 'available') {
      errors.push('alignment: requires available transcript and speech layers');
    } else {
      if (alignment.transcriptLayerId !== transcript.layerId) errors.push('alignment.transcriptLayerId: does not match the transcript layer');
      if (alignment.speechLayerId !== speech.layerId) errors.push('alignment.speechLayerId: does not match the speech layer');
      checkUnique('alignment.conflicts', alignment.conflicts.map(c => c.id));
      alignment.conflicts.forEach(c => conflictWord.set(c.id, c.wordId));
      const policy: AlignmentPolicy = { policyVersion: alignment.policyVersion, toleranceMs: alignment.toleranceMs };
      const expected = detectVadConflicts(transcript.words, speech, policy).map(conflictSignature).sort();
      const actual = alignment.conflicts.map(conflictSignature).sort();
      if (expected.join('|') !== actual.join('|')) {
        errors.push(`alignment.conflicts: do not match policy ${alignment.policyVersion} (expected ${expected.length}, found ${actual.length} or different spans)`);
      }
    }
  }

  // Events
  checkUnique('events', timeline.events.map(e => e.id));
  timeline.events.forEach((event, i) => {
    const where = `events[${i}]`;
    checkProducer(where, event.producerId, ['asr', 'vad', 'event-detector']);
    if (event.timeStatus === 'known') checkSpan(where, event.startMs, event.endMs);
    for (const layerId of event.sourceLayerIds) {
      if (!layerIds.includes(layerId)) errors.push(`${where}.sourceLayerIds: unknown layer "${layerId}"`);
    }
    if (event.wordIds.length > 0) {
      if (transcript.status !== 'available' || !event.sourceLayerIds.includes(transcript.layerId)) {
        errors.push(`${where}.wordIds: evidence words require the transcript layer in sourceLayerIds`);
      }
      let previous = -1;
      for (const wordId of event.wordIds) {
        const index = wordIndex.get(wordId);
        if (index === undefined) errors.push(`${where}.wordIds: unknown word "${wordId}"`);
        else if (index <= previous) errors.push(`${where}.wordIds: must be unique and in transcript order`);
        else previous = index;
      }
    }
    const expectedConflicts = [...conflictWord].filter(([, wordId]) => event.wordIds.includes(wordId)).map(([id]) => id).sort();
    for (const id of event.conflictIds) {
      if (!conflictWord.has(id)) errors.push(`${where}.conflictIds: unknown conflict "${id}"`);
    }
    if ([...event.conflictIds].sort().join('|') !== expectedConflicts.join('|')) {
      errors.push(`${where}.conflictIds: must list exactly the conflicts on its evidence words`);
    }
  });

  return errors;
}

function conflictSignature(c: VadConflict): string {
  return `${c.wordId}@${c.gapStartMs}-${c.gapEndMs}:${c.overlapMs}/${c.wordDurationMs}`;
}
