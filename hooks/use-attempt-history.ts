import { useEffect, useRef, useState } from 'react';
import type { AnalysisResult } from '@/components/practice/analysis-result';
import type { InterviewQuestion } from '@/components/practice/questions';
import {
  compareAttempts,
  selectBaseline,
  type AttemptComparison,
} from '@/components/practice/session-history';
import { getCurrentUserHistorySource } from '@/components/practice/session-history-runtime';
import { isValidEntry } from '@/components/practice/session-history-store';

type SaveOutcome =
  | { key: string; status: 'saved'; comparison: AttemptComparison }
  | { key: string; status: 'failed' };

/**
 * Saves each successful submission to local history exactly once and returns
 * the comparison against the previous attempt at the same question.
 *
 * `attemptKey` identifies one successful submission (pass null until there is one).
 * Results from an older attempt are ignored once the key changes, so starting a new
 * recording mid-save never shows a stale comparison.
 */
export function useSaveAttemptToHistory({
  attemptKey,
  question,
  analysis,
  durationSeconds,
  audioUri,
}: {
  attemptKey: string | null;
  question: InterviewQuestion;
  analysis: AnalysisResult;
  durationSeconds: number;
  audioUri: string | null;
}): { comparison: AttemptComparison | null; saveFailed: boolean } {
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);
  // The key we have already started saving; guards against re-renders saving twice.
  const startedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (attemptKey === null) {
      startedKeyRef.current = null;
      return;
    }
    if (startedKeyRef.current === attemptKey) return;
    startedKeyRef.current = attemptKey;
    const isStillCurrent = () => startedKeyRef.current === attemptKey;

    (async () => {
      try {
        const source = getCurrentUserHistorySource();
        const saved = await source.save({
          id: `session-${Date.now()}`,
          questionId: question.id,
          questionText: question.text,
          recordedAt: new Date().toISOString(),
          durationSeconds,
          sourceAudioUri: audioUri,
          analysis,
        });
        const { entries } = await source.loadAll();
        const baseline = selectBaseline(saved, entries.filter(isValidEntry).map(entry => entry.session));
        if (isStillCurrent()) {
          setOutcome({ key: attemptKey, status: 'saved', comparison: compareAttempts(saved, baseline) });
        }
      } catch {
        // Live results stay visible; the screen shows a quiet "not saved" note instead.
        if (isStillCurrent()) setOutcome({ key: attemptKey, status: 'failed' });
      }
    })();
  }, [attemptKey, question.id, question.text, durationSeconds, audioUri, analysis]);

  const current = outcome?.key === attemptKey ? outcome : null;
  return {
    comparison: current?.status === 'saved' ? current.comparison : null,
    saveFailed: current?.status === 'failed',
  };
}

/**
 * History's "Repeat this question" navigates Home with a fresh `attempt` param.
 * Each new value clears the recorder once so the user starts the question over.
 */
export function useResetOnRepeat(attempt: string | undefined, resetSession: () => void): void {
  const handledAttemptRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!attempt || handledAttemptRef.current === attempt) return;
    handledAttemptRef.current = attempt;
    resetSession();
  }, [attempt, resetSession]);
}
