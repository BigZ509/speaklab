import { emptyAnalysisFixture, successfulAnalysisFixture } from './analysis-result-fixtures';
import type { HistoryListState } from './history-list-view';
import { INTERVIEW_QUESTIONS } from './questions';
import type { SessionDetailState } from './session-detail-view';
import {
  compareAttempts,
  selectBaseline,
  type InterviewSession,
  type SessionAudio,
} from './session-history';

export const historyFixtureSessions: InterviewSession[] = [
  {
    id: 'fixture-s2',
    questionId: INTERVIEW_QUESTIONS[0].id,
    questionText: INTERVIEW_QUESTIONS[0].text,
    recordedAt: '2026-12-15T11:30:00Z',
    durationSeconds: 18,
    audioUri: null,
    analysis: successfulAnalysisFixture,
  },
  {
    id: 'fixture-s1',
    questionId: INTERVIEW_QUESTIONS[0].id,
    questionText: INTERVIEW_QUESTIONS[0].text,
    recordedAt: '2026-12-14T16:15:00Z',
    durationSeconds: 22,
    audioUri: null,
    analysis: {
      ...successfulAnalysisFixture,
      fillerEvents: [
        ...successfulAnalysisFixture.fillerEvents,
        { phrase: 'um', startWordIndex: 3, endWordIndex: 3, start: 1.2, end: 1.4 },
      ],
    },
  },
  {
    id: 'fixture-s3',
    questionId: INTERVIEW_QUESTIONS[1].id,
    questionText: INTERVIEW_QUESTIONS[1].text,
    recordedAt: '2026-12-13T09:00:00Z',
    durationSeconds: 4,
    audioUri: null,
    analysis: emptyAnalysisFixture,
  },
];

export const SL14_PREVIEW_STATES = [
  'list-saved',
  'list-empty',
  'list-failed',
  'list-unreadable',
  'detail-saved',
  'detail-expired',
  'detail-failed',
  'detail-not-found',
] as const;

export type Sl14PreviewState = (typeof SL14_PREVIEW_STATES)[number];

const noop = () => {};

/** Fixture-backed view states for the dev preview, matching what the real screens can produce. */
export function sl14PreviewState(
  state: Sl14PreviewState,
):
  | { screen: 'list'; state: HistoryListState }
  | { screen: 'detail'; state: SessionDetailState } {
  const latest = historyFixtureSessions[0];
  const detail = (audio: SessionAudio): { screen: 'detail'; state: SessionDetailState } => ({
    screen: 'detail',
    state: {
      status: 'ready',
      session: latest,
      audio,
      comparison: compareAttempts(latest, selectBaseline(latest, historyFixtureSessions)),
      playback: {
        status: audio.status === 'available' ? { status: 'ready', durationMs: null } : { status: 'unavailable', reason: audio.reason },
        positionMs: null,
        playing: false,
        selectedId: null,
        onPlayFromStart: noop,
      },
      onRepeat: noop,
      onDelete: noop,
    },
  });

  switch (state) {
    case 'list-saved':
      return { screen: 'list', state: { status: 'ready', sessions: historyFixtureSessions, corruptCount: 0, onOpenSession: noop } };
    case 'list-empty':
      return { screen: 'list', state: { status: 'ready', sessions: [], corruptCount: 0, onOpenSession: noop } };
    case 'list-failed':
      return { screen: 'list', state: { status: 'error', message: 'Could not load saved interview history.', onRetry: noop } };
    case 'list-unreadable':
      return {
        screen: 'list',
        state: { status: 'error', message: 'Saved history data is not valid JSON.', onRetry: noop, onClearHistory: noop },
      };
    case 'detail-saved':
      return detail({ status: 'available', uri: 'file:///fixture.m4a' });
    case 'detail-expired':
      return detail({ status: 'unavailable', reason: 'expired' });
    case 'detail-failed':
      return { screen: 'detail', state: { status: 'error', message: 'Could not load this session.', onRetry: noop } };
    case 'detail-not-found':
      return { screen: 'detail', state: { status: 'not-found', onBack: noop } };
  }
}
