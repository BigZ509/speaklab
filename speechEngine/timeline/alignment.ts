import type { SpeechInterval, TimelineWord } from './speech-timeline';

/**
 * Diagnostic rule for "a word timestamp falls inside VAD-detected silence".
 * PROVISIONAL until SL-15 (#22) decides how VAD and ASR timing should be combined.
 * Conflicts are evidence only: they never move, trim or delete either prediction,
 * and they do not choose a winner.
 */
export type AlignmentPolicy = { policyVersion: string; toleranceMs: number };

/** Pilot default. Payloads always state the policy they used, so this can change safely. */
export const PILOT_ALIGNMENT_POLICY: AlignmentPolicy = { policyVersion: 'overlap-v1-pilot', toleranceMs: 50 };

export type VadConflict = {
  id: string;
  kind: 'word-in-vad-silence';
  wordId: string;
  /** The non-speech gap (within VAD coverage) the word overlaps. */
  gapStartMs: number;
  gapEndMs: number;
  overlapMs: number;
  /** Kept so proportional rules can be evaluated later from the same payload. */
  wordDurationMs: number;
};

type Span = { startMs: number; endMs: number };

/**
 * Non-speech gaps inside the VAD coverage: the coverage minus the union of speech
 * intervals. Overlapping or touching intervals are merged for this calculation only.
 */
export function nonSpeechGaps(coverage: Span, intervals: readonly SpeechInterval[]): Span[] {
  const sorted = intervals
    .map(({ startMs, endMs }) => ({ startMs: Math.max(startMs, coverage.startMs), endMs: Math.min(endMs, coverage.endMs) }))
    .filter(s => s.endMs > s.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const gaps: Span[] = [];
  let cursor = coverage.startMs;
  for (const speech of sorted) {
    if (speech.startMs > cursor) gaps.push({ startMs: cursor, endMs: speech.startMs });
    cursor = Math.max(cursor, speech.endMs);
  }
  if (cursor < coverage.endMs) gaps.push({ startMs: cursor, endMs: coverage.endMs });
  return gaps;
}

/**
 * One conflict per (word, gap) intersection that is longer than the tolerance,
 * or that contains the whole word. Words with unknown timing are not assessable.
 * Touching boundaries overlap by 0 ms under half-open intervals.
 */
export function detectVadConflicts(
  words: readonly TimelineWord[],
  speech: { coverage: Span; intervals: readonly SpeechInterval[] },
  policy: AlignmentPolicy,
): VadConflict[] {
  const gaps = nonSpeechGaps(speech.coverage, speech.intervals);
  const conflicts: VadConflict[] = [];

  for (const word of words) {
    if (word.timeStatus !== 'known') continue;
    const wordDurationMs = word.endMs - word.startMs;
    for (const gap of gaps) {
      const overlapMs = Math.min(word.endMs, gap.endMs) - Math.max(word.startMs, gap.startMs);
      if (overlapMs <= 0) continue;
      if (overlapMs > policy.toleranceMs || overlapMs === wordDurationMs) {
        conflicts.push({
          id: `c${conflicts.length + 1}`,
          kind: 'word-in-vad-silence',
          wordId: word.id,
          gapStartMs: gap.startMs,
          gapEndMs: gap.endMs,
          overlapMs,
          wordDurationMs,
        });
      }
    }
  }
  return conflicts;
}
