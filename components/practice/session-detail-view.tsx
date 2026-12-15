import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AnalysisResultView } from './analysis-result-view';
import { AttemptComparisonTable } from './attempt-comparison-table';
import type { AttemptComparison, InterviewSession, SessionAudio } from './session-history';
import { practiceTokens as t } from './tokens';

export type SessionDetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string; onRetry: () => void }
  | { status: 'not-found'; onBack: () => void }
  | {
      status: 'ready';
      session: InterviewSession;
      audio: SessionAudio;
      comparison: AttemptComparison;
      onPlay: () => void;
      onRepeat: () => void;
      onDelete: () => void;
    };

/** Presentational session detail. The session screen and the dev preview both render this. */
export function SessionDetailView({ state }: { state: SessionDetailState }) {
  if (state.status === 'loading') {
    return (
      <View style={styles.centered}>
        <ActivityIndicator />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Couldn’t load this session</Text>
        <Text style={styles.errorText}>{state.message}</Text>
        <Pressable accessibilityRole="button" onPress={state.onRetry} style={styles.secondaryBtn}>
          <Text style={styles.secondaryText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  if (state.status === 'not-found') {
    return (
      <View style={styles.centered}>
        <Text style={styles.title}>Session not found</Text>
        <Text style={styles.muted}>This session may have been deleted.</Text>
        <Pressable accessibilityRole="button" onPress={state.onBack} style={styles.secondaryBtn}>
          <Text style={styles.secondaryText}>Back to history</Text>
        </Pressable>
      </View>
    );
  }

  const { session, audio, comparison, onPlay, onRepeat, onDelete } = state;

  return (
    <>
      <View style={styles.headerCard}>
        <Text style={styles.questionText}>{session.questionText}</Text>
        <Text style={styles.muted}>{new Date(session.recordedAt).toLocaleString()}</Text>
        {audio.status === 'available' ? (
          <Pressable accessibilityRole="button" onPress={onPlay} style={styles.secondaryBtn}>
            <Text style={styles.secondaryText}>Play recording</Text>
          </Pressable>
        ) : (
          <Text style={styles.muted}>{AUDIO_UNAVAILABLE_COPY[audio.reason]}</Text>
        )}
      </View>

      <AttemptComparisonTable comparison={comparison} />
      <AnalysisResultView result={session.analysis} />

      <Pressable accessibilityRole="button" onPress={onRepeat} style={styles.primaryBtn}>
        <Text style={styles.primaryText}>Repeat this question</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onDelete} style={styles.deleteBtn}>
        <Text style={styles.deleteText}>Delete session</Text>
      </Pressable>
    </>
  );
}

const AUDIO_UNAVAILABLE_COPY: Record<Extract<SessionAudio, { status: 'unavailable' }>['reason'], string> = {
  expired: 'Audio expired on device (transcript and metrics preserved).',
  'not-saved': 'Audio was not saved for this session (transcript and metrics preserved).',
};

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: t.spacing.sm, padding: 24 },
  headerCard: {
    backgroundColor: t.color.surface,
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: t.spacing.xs,
    padding: t.spacing.md,
  },
  questionText: { color: t.color.text, ...t.type.body, fontWeight: '600' },
  title: { color: t.color.text, ...t.type.title },
  muted: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  errorText: { color: t.color.error, ...t.type.body, textAlign: 'center' },
  primaryBtn: {
    alignItems: 'center',
    backgroundColor: t.color.primary,
    borderRadius: t.radius.card,
    justifyContent: 'center',
    minHeight: 52,
  },
  primaryText: { color: t.color.onPrimary, ...t.type.label },
  secondaryBtn: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: 1,
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
  },
  secondaryText: { color: t.color.text, ...t.type.label },
  deleteBtn: {
    alignItems: 'center',
    borderColor: t.color.error,
    borderRadius: t.radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  deleteText: { color: t.color.error, ...t.type.label },
});
