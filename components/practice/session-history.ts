import type { AnalysisResult } from './analysis-result';

export type MetricValue =
  | { status: 'available'; value: number }
  | { status: 'unavailable'; reason: string };

export type SessionAudio =
  | { status: 'available'; uri: string }
  | { status: 'unavailable'; reason: 'expired' | 'not-saved' };

export type InterviewSession = {
  id: string;
  questionId: string;
  questionText: string;
  recordedAt: string;
  durationSeconds: number | null;
  audioUri: string | null;
  analysis: AnalysisResult;
};

export type SessionMetrics = {
  wordCount: MetricValue;
  fillerCount: MetricValue;
  fillersPer100Words: MetricValue;
  durationSeconds: MetricValue;
  wordsPerMinute: MetricValue;
};

export type ComparisonMetricKey =
  | 'wordCount'
  | 'fillerCount'
  | 'fillersPer100Words'
  | 'durationSeconds'
  | 'wordsPerMinute';

export type ComparisonRow = {
  key: ComparisonMetricKey;
  label: string;
  unit: string;
  previous: MetricValue;
  current: MetricValue;
  delta: number | null;
};

export type AttemptComparison = {
  baseline: InterviewSession | null;
  rows: ComparisonRow[];
  measuredDifferently: boolean;
};

export type QuestionSessionGroup = {
  questionId: string;
  questionText: string;
  sessions: InterviewSession[];
};

const round1 = (value: number): number => Math.round(value * 10) / 10;

function countSpokenWords(analysis: AnalysisResult): number {
  if (analysis.transcript.words.length > 0) return analysis.transcript.words.length;
  const trimmed = analysis.transcript.text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function extractPaceWpm(analysis: AnalysisResult): MetricValue {
  if (analysis.pace.status !== 'available') {
    return { status: 'unavailable', reason: analysis.pace.reason };
  }
  const wpms = analysis.pace.values
    .map(w => w.wordsPerMinute)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (wpms.length === 0) {
    return { status: 'unavailable', reason: 'No pace windows available.' };
  }
  const avg = wpms.reduce((sum, v) => sum + v, 0) / wpms.length;
  return { status: 'available', value: round1(avg) };
}

export function extractMetrics(
  session: Pick<InterviewSession, 'analysis' | 'durationSeconds'>,
): SessionMetrics {
  const { analysis, durationSeconds } = session;
  const validDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds >= 0;
  const durationMetric: MetricValue = validDuration
    ? { status: 'available', value: durationSeconds }
    : { status: 'unavailable', reason: 'Duration not recorded.' };

  if (analysis.status === 'error') {
    const reason = analysis.errorMessage || 'Analysis failed.';
    return {
      wordCount: { status: 'unavailable', reason },
      fillerCount: { status: 'unavailable', reason },
      fillersPer100Words: { status: 'unavailable', reason },
      // The recording itself happened, so its stored length is still real.
      durationSeconds: durationMetric,
      wordsPerMinute: { status: 'unavailable', reason },
    };
  }

  if (analysis.status === 'empty') {
    return {
      wordCount: { status: 'available', value: 0 },
      fillerCount: { status: 'available', value: 0 },
      fillersPer100Words: { status: 'unavailable', reason: 'No spoken words.' },
      durationSeconds: durationMetric,
      wordsPerMinute: { status: 'unavailable', reason: 'No spoken words.' },
    };
  }

  const words = countSpokenWords(analysis);
  const fillers = analysis.fillerEvents.length;
  return {
    wordCount: { status: 'available', value: words },
    fillerCount: { status: 'available', value: fillers },
    fillersPer100Words: words > 0
      ? { status: 'available', value: round1((fillers / words) * 100) }
      : { status: 'unavailable', reason: 'No spoken words.' },
    durationSeconds: durationMetric,
    wordsPerMinute: extractPaceWpm(analysis),
  };
}

export function selectBaseline(
  current: InterviewSession,
  sessions: readonly InterviewSession[],
): InterviewSession | null {
  const currentTime = Date.parse(current.recordedAt);
  if (!Number.isFinite(currentTime)) return null;

  let best: InterviewSession | null = null;
  let bestTime = -Infinity;

  for (const candidate of sessions) {
    if (candidate.id === current.id) continue;
    if (candidate.questionId !== current.questionId) continue;
    if (candidate.analysis.status !== 'success') continue;
    const candidateTime = Date.parse(candidate.recordedAt);
    if (!Number.isFinite(candidateTime) || candidateTime >= currentTime) continue;
    if (candidateTime > bestTime) {
      best = candidate;
      bestTime = candidateTime;
    }
  }
  return best;
}

const METRIC_ROWS: readonly { key: ComparisonMetricKey; label: string; unit: string }[] = [
  { key: 'fillerCount', label: 'Fillers', unit: '' },
  { key: 'fillersPer100Words', label: 'Fillers / 100 words', unit: '' },
  { key: 'wordCount', label: 'Words', unit: '' },
  { key: 'durationSeconds', label: 'Duration', unit: 's' },
  { key: 'wordsPerMinute', label: 'Pace', unit: 'wpm' },
];

export function compareAttempts(
  current: InterviewSession,
  baseline: InterviewSession | null,
): AttemptComparison {
  const currentMetrics = extractMetrics(current);
  const baselineMetrics = baseline ? extractMetrics(baseline) : null;
  const noBaseline: MetricValue = { status: 'unavailable', reason: 'No baseline' };

  const rows: ComparisonRow[] = METRIC_ROWS.map(({ key, label, unit }) => {
    const cur = currentMetrics[key];
    const prev = baselineMetrics ? baselineMetrics[key] : noBaseline;
    const delta = cur.status === 'available' && prev.status === 'available'
      ? round1(cur.value - prev.value)
      : null;
    return { key, label, unit, previous: prev, current: cur, delta };
  });

  const measuredDifferently = baseline !== null && (
    current.analysis.schemaVersion !== baseline.analysis.schemaVersion ||
    current.analysis.source.provider !== baseline.analysis.source.provider ||
    current.analysis.source.model !== baseline.analysis.source.model
  );

  return { baseline, rows, measuredDifferently };
}

const withUnit = (value: number, unit: string): string => (unit ? `${value} ${unit}` : `${value}`);

/** Formats a metric for display; unavailable values read as "n/a" (the reason is exposed separately). */
export function formatMetricValue(metric: MetricValue, unit = ''): string {
  return metric.status === 'available' ? withUnit(metric.value, unit) : 'n/a';
}

export function formatSignedDelta(delta: number | null, unit = ''): string {
  if (delta === null) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${withUnit(delta, unit)}`;
}

/** One-line list summary such as "42 words · 3 fillers · 18 s"; unavailable metrics are left out. */
export function formatSessionSummary(session: Pick<InterviewSession, 'analysis' | 'durationSeconds'>): string {
  const metrics = extractMetrics(session);
  const parts: string[] = [];
  if (metrics.wordCount.status === 'available') {
    parts.push(withUnit(metrics.wordCount.value, metrics.wordCount.value === 1 ? 'word' : 'words'));
  }
  if (metrics.fillerCount.status === 'available') {
    parts.push(withUnit(metrics.fillerCount.value, metrics.fillerCount.value === 1 ? 'filler' : 'fillers'));
  }
  if (metrics.durationSeconds.status === 'available') {
    parts.push(withUnit(metrics.durationSeconds.value, 's'));
  }
  return parts.length > 0 ? parts.join(' · ') : 'No metrics available';
}

export function groupSessionsByQuestion(
  sessions: readonly InterviewSession[],
  questionOrder: readonly string[] = [],
): QuestionSessionGroup[] {
  const sorted = [...sessions].sort(
    (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt),
  );
  const byQuestion = new Map<string, QuestionSessionGroup>();

  for (const session of sorted) {
    const existing = byQuestion.get(session.questionId);
    if (existing) {
      existing.sessions.push(session);
    } else {
      byQuestion.set(session.questionId, {
        questionId: session.questionId,
        questionText: session.questionText,
        sessions: [session],
      });
    }
  }

  const ordered: QuestionSessionGroup[] = [];
  for (const qId of questionOrder) {
    const group = byQuestion.get(qId);
    if (group) {
      ordered.push(group);
      byQuestion.delete(qId);
    }
  }
  for (const group of byQuestion.values()) ordered.push(group);
  return ordered;
}
