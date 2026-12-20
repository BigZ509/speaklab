import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { INTERVIEW_QUESTIONS } from './questions';
import {
  formatSessionSummary,
  groupSessionsByQuestion,
  type InterviewSession,
} from './session-history';
import { practiceTokens as t } from './tokens';

export type HistoryListState =
  | { status: 'loading' }
  | {
      status: 'error';
      message: string;
      onRetry: () => void;
      /** Only offered when the saved data itself is unreadable, since retrying can never fix that. */
      onClearHistory?: () => void;
    }
  | {
      status: 'ready';
      sessions: InterviewSession[];
      corruptCount: number;
      onOpenSession: (id: string) => void;
    };

const QUESTION_ORDER = INTERVIEW_QUESTIONS.map(q => q.id);

/** Presentational History list. The History tab and the dev preview both render this. */
export function HistoryListView({ state }: { state: HistoryListState }) {
  if (state.status === 'loading') {
    return (
      <View style={styles.stateBox}>
        <ActivityIndicator />
        <Text style={styles.stateText}>Loading saved sessions…</Text>
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.stateBox}>
        <Text style={styles.errorText}>{state.message}</Text>
        <Pressable accessibilityRole="button" onPress={state.onRetry} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>Retry</Text>
        </Pressable>
        {state.onClearHistory && (
          <>
            <Text style={styles.stateText}>
              Saved history on this device can’t be read. Clearing it lets new attempts save again.
            </Text>
            <Pressable accessibilityRole="button" onPress={state.onClearHistory} style={styles.destructiveButton}>
              <Text style={styles.destructiveButtonText}>Clear saved history</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const { sessions, corruptCount, onOpenSession } = state;

  if (sessions.length === 0 && corruptCount === 0) {
    return (
      <View style={styles.stateBox}>
        <Text style={styles.emptyTitle}>No saved sessions yet</Text>
        <Text style={styles.stateText}>
          Complete a practice recording on the Home tab to save your first attempt and build a baseline.
        </Text>
      </View>
    );
  }

  return (
    <>
      {groupSessionsByQuestion(sessions, QUESTION_ORDER).map(group => (
        <View key={group.questionId} style={styles.group}>
          <Text style={styles.questionTitle}>{group.questionText}</Text>
          {group.sessions.map(session => (
            <Pressable
              key={session.id}
              accessibilityRole="button"
              onPress={() => onOpenSession(session.id)}
              style={styles.card}>
              <Text style={styles.date}>{new Date(session.recordedAt).toLocaleString()}</Text>
              <Text style={styles.metrics}>{formatSessionSummary(session)}</Text>
              <AnalysisStatusNote status={session.analysis.status} />
            </Pressable>
          ))}
        </View>
      ))}

      {corruptCount > 0 && (
        <View style={styles.corruptBox}>
          <Text style={styles.errorText}>
            {corruptCount} saved {corruptCount === 1 ? 'entry' : 'entries'} could not be read and {corruptCount === 1 ? 'is' : 'are'} hidden.
          </Text>
        </View>
      )}
    </>
  );
}

function AnalysisStatusNote({ status }: { status: InterviewSession['analysis']['status'] }) {
  if (status === 'empty') return <Text style={styles.metrics}>No speech detected</Text>;
  if (status === 'error') return <Text style={styles.errorNote}>Analysis failed</Text>;
  return null;
}

const styles = StyleSheet.create({
  group: { gap: t.spacing.xs },
  questionTitle: { color: t.color.text, ...t.type.body, fontWeight: '600', marginBottom: 4 },
  card: {
    backgroundColor: t.color.surface,
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
    padding: t.spacing.md,
  },
  date: { color: t.color.text, ...t.type.label },
  metrics: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  errorNote: { color: t.color.error, fontSize: 13, lineHeight: 18 },
  stateBox: {
    backgroundColor: t.color.surface,
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: t.spacing.sm,
    padding: t.spacing.lg,
  },
  emptyTitle: { color: t.color.text, ...t.type.title },
  stateText: { color: t.color.textSecondary, ...t.type.body },
  errorText: { color: t.color.error, ...t.type.body },
  primaryButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: t.color.primary,
    borderRadius: t.radius.card,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
  },
  primaryButtonText: { color: t.color.onPrimary, ...t.type.label },
  destructiveButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderColor: t.color.error,
    borderRadius: t.radius.card,
    borderWidth: 1,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
  },
  destructiveButtonText: { color: t.color.error, ...t.type.label },
  corruptBox: {
    borderColor: t.color.error,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    padding: t.spacing.md,
  },
});
