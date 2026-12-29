import type { TranscriptResults } from '@/scripts/types/types';
import type { FillerResults } from './feedback';

export type AnalysisWord = {
  word: string;
  start: number | null;
  end: number | null;
};

export type FillerEvent = {
  phrase: string;
  startWordIndex: number | null;
  endWordIndex: number | null;
  start: number | null;
  end: number | null;
};

export type PaceWindow = {
  start: number | null;
  end: number | null;
  wordsPerMinute: number | null;
};

export type PauseEvent = {
  start: number | null;
  end: number | null;
  confidence: number | null;
};

export type AnalysisValues<T> =
  | { status: 'available'; values: T[] }
  | { status: 'unavailable'; reason: string };

export type AnalysisSource = {
  provider: string | null;
  model: string | null;
  modelVersion: string | null;
};

export type AnalysisResult = {
  schemaVersion: 1;
  status: 'success' | 'empty' | 'error';
  source: AnalysisSource;
  transcript: { text: string; words: AnalysisWord[] };
  fillerEvents: FillerEvent[];
  pace: AnalysisValues<PaceWindow>;
  pauses: AnalysisValues<PauseEvent>;
  errorMessage?: string;
};

const unavailable = { status: 'unavailable' as const, reason: 'Not provided by the current API.' };

function validRange(start: unknown, end: unknown): boolean {
  if (start === null && end === null) return true;
  return typeof start === 'number' && Number.isFinite(start) && start >= 0 &&
    typeof end === 'number' && Number.isFinite(end) && end > start;
}

function rangeValue(start: unknown, end: unknown): { start: number | null; end: number | null } {
  if (start === null && end === null) return { start: null, end: null };
  if (!validRange(start, end) || typeof start !== 'number' || typeof end !== 'number') return { start: null, end: null };

  return { start, end };
}

// The analyzer copies raw word boundaries, including zero-duration ones.
// They can identify a word even when they cannot describe a useful duration.
function boundaryKey(start: unknown, end: unknown): string | null {
  if (typeof start !== 'number' || typeof end !== 'number' ||
      !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return null;
  return `${start}:${end}`;
}

function mapFillerEvents(words: TranscriptResults['words'], fillerResults: FillerResults | null): FillerEvent[] {
  const events: FillerEvent[] = [];
  const tokens = words.map(({ word }) => word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, ''));

  for (const [phrase, occurrences] of fillerResults ?? []) {
    if (!Array.isArray(occurrences)) continue;
    const groups = new Map<string, { events: FillerEvent[]; indexes: number[] }>();
    for (const occurrence of occurrences) {
      const { start, end } = isRecord(occurrence) ? occurrence : {};
      const event: FillerEvent = {
        phrase, ...rangeValue(start, end), startWordIndex: null, endWordIndex: null,
      };
      events.push(event);
      const key = boundaryKey(start, end);
      if (key === null) continue;
      const group = groups.get(key) ?? { events: [], indexes: [] };
      group.events.push(event);
      groups.set(key, group);
    }

    const parts = phrase.split(' ');
    for (let i = 0; i <= words.length - parts.length; i++) {
      if (!parts.every((part, offset) => tokens[i + offset] === part)) continue;
      const key = boundaryKey(words[i].start, words[i + parts.length - 1].end);
      if (key !== null) groups.get(key)?.indexes.push(i);
    }

    // The analyzer emits each phrase in transcript order. Only pair repeated
    // spans when all occurrences are accounted for, never guess a subset.
    for (const group of groups.values()) {
      if (group.indexes.length !== group.events.length) continue;
      group.events.forEach((event, i) => {
        event.startWordIndex = group.indexes[i];
        event.endWordIndex = group.indexes[i] + parts.length - 1;
      });
    }
  }

  return events.sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity)
    || (a.startWordIndex ?? Infinity) - (b.startWordIndex ?? Infinity));
}

/** Sections measured by speechEngine/pace.ts, in seconds. */
export type MeasuredPace = readonly { startTime: number; endTime: number; wpm: number }[];

/** Shown to the user, so it explains rather than names a cause. */
export const PACE_TOO_SHORT = 'This answer was too short to measure pace.';

function mapPace(sections: MeasuredPace | null): AnalysisResult['pace'] {
  if (sections === null) return unavailable;
  if (sections.length === 0) return { status: 'unavailable', reason: PACE_TOO_SHORT };
  return {
    status: 'available',
    values: sections.map(({ startTime, endTime, wpm }) => ({ start: startTime, end: endTime, wordsPerMinute: wpm })),
  };
}

/**
 * Map the live transcript and on-device analysis into the UI contract.
 * Pauses stay unavailable until their accuracy is checked (#22), and the
 * backend does not return provider/model metadata.
 */
export function mapLiveAnalysisResult(
  transcript: TranscriptResults,
  fillerResults: FillerResults | null,
  paceSections: MeasuredPace | null = null,
): AnalysisResult {
  const words = transcript.words.map(({ word, start, end }) => ({
    word,
    ...rangeValue(start, end),
  }));
  const text = transcript.text.trim() ? transcript.text : words.map(({ word }) => word.trim()).join(' ').trim();
  const isEmpty = !text;

  return {
    schemaVersion: 1,
    status: isEmpty ? 'empty' : 'success',
    source: { provider: null, model: null, modelVersion: null },
    transcript: { text, words: isEmpty ? [] : words },
    fillerEvents: isEmpty ? [] : mapFillerEvents(transcript.words, fillerResults),
    pace: isEmpty ? unavailable : mapPace(paceSections),
    pauses: unavailable,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isTimeRange(value: Record<string, unknown>): boolean {
  return validRange(value.start, value.end);
}

function isWord(value: unknown): value is AnalysisWord {
  return isRecord(value) && typeof value.word === 'string' && isTimeRange(value);
}

function isFillerEvent(value: unknown, wordCount: number): value is FillerEvent {
  if (!isRecord(value) || typeof value.phrase !== 'string' || !value.phrase.trim() || !isTimeRange(value)) return false;

  const hasNoIndexes = value.startWordIndex === null && value.endWordIndex === null;
  const hasValidIndexes = Number.isInteger(value.startWordIndex) && Number.isInteger(value.endWordIndex) &&
    (value.startWordIndex as number) >= 0 && (value.endWordIndex as number) >= (value.startWordIndex as number) &&
    (value.endWordIndex as number) < wordCount;

  return hasNoIndexes || hasValidIndexes;
}

function isPaceWindow(value: unknown): value is PaceWindow {
  return isRecord(value) && isTimeRange(value) &&
    (value.wordsPerMinute === null || (typeof value.wordsPerMinute === 'number' && Number.isFinite(value.wordsPerMinute) && value.wordsPerMinute >= 0));
}

function isPauseEvent(value: unknown): value is PauseEvent {
  return isRecord(value) && isTimeRange(value) &&
    (value.confidence === null || (typeof value.confidence === 'number' && Number.isFinite(value.confidence) && value.confidence >= 0 && value.confidence <= 1));
}

function isAnalysisValues<T>(value: unknown, isItem: (item: unknown) => item is T): value is AnalysisValues<T> {
  if (!isRecord(value)) return false;
  if (value.status === 'unavailable') return typeof value.reason === 'string' && value.reason.trim().length > 0;
  return value.status === 'available' && Array.isArray(value.values) && value.values.every(isItem);
}

/** Guard the UI boundary so invalid fixture/live data is never rendered. */
export function isAnalysisResult(value: unknown): value is AnalysisResult {
  if (!isRecord(value) || value.schemaVersion !== 1 || !['success', 'empty', 'error'].includes(String(value.status))) return false;
  if (!isRecord(value.source) || !isNullableString(value.source.provider) ||
    !isNullableString(value.source.model) || !isNullableString(value.source.modelVersion)) return false;
  const transcript = value.transcript;
  if (!isRecord(transcript) || typeof transcript.text !== 'string') return false;
  const words = transcript.words;
  if (!Array.isArray(words) || !words.every(isWord)) return false;
  const fillerEvents = value.fillerEvents;
  if (!Array.isArray(fillerEvents) || !fillerEvents.every(event => isFillerEvent(event, words.length))) return false;
  if (!isAnalysisValues(value.pace, isPaceWindow) || !isAnalysisValues(value.pauses, isPauseEvent)) return false;
  if (value.status === 'error' && (typeof value.errorMessage !== 'string' || !value.errorMessage.trim())) return false;
  if (value.status === 'empty' && (transcript.text.trim() !== '' || words.length > 0 || fillerEvents.length > 0)) return false;
  return true;
}
