import { useAudioPlayer } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SessionDetailView, type SessionDetailState } from '@/components/practice/session-detail-view';
import {
  compareAttempts,
  selectBaseline,
  type InterviewSession,
  type SessionAudio,
} from '@/components/practice/session-history';
import { getCurrentUserHistorySource } from '@/components/practice/session-history-runtime';
import { historyErrorMessage, isValidEntry } from '@/components/practice/session-history-store';
import { practiceTokens as t } from '@/components/practice/tokens';
import { EVIDENCE_STATUS_INTERVAL_MS, useEvidencePlayback } from '@/hooks/use-evidence-playback';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'not-found' }
  | { status: 'ready'; session: InterviewSession; audio: SessionAudio; allSessions: InterviewSession[] };

export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);

  const loadedAudio = load.status === 'ready' ? load.audio : null;
  const player = useAudioPlayer(loadedAudio?.status === 'available' ? loadedAudio.uri : null, {
    updateInterval: EVIDENCE_STATUS_INTERVAL_MS,
  });
  const playback = useEvidencePlayback(
    player,
    loadedAudio === null ? 'none' : loadedAudio.status === 'available' ? 'available' : loadedAudio.reason,
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (typeof id !== 'string' || !id) {
        setLoad({ status: 'not-found' });
        return;
      }
      setLoad({ status: 'loading' });
      try {
        const { entries } = await getCurrentUserHistorySource().loadAll();
        if (cancelled) return;
        const valid = entries.filter(isValidEntry);
        const match = valid.find(entry => entry.session.id === id);
        setLoad(match
          ? { status: 'ready', session: match.session, audio: match.audio, allSessions: valid.map(entry => entry.session) }
          : { status: 'not-found' });
      } catch (error) {
        if (!cancelled) setLoad({ status: 'error', message: historyErrorMessage(error, 'Could not load this session.') });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reloadToken]);

  const retry = useCallback(() => setReloadToken(token => token + 1), []);

  return (
    <SafeAreaView edges={['bottom']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.screen}>
        <SessionDetailView state={toViewState(load)} />
      </ScrollView>
    </SafeAreaView>
  );

  function toViewState(current: LoadState): SessionDetailState {
    switch (current.status) {
      case 'loading':
        return current;
      case 'error':
        return { ...current, onRetry: retry };
      case 'not-found':
        return { status: 'not-found', onBack: () => router.back() };
      case 'ready': {
        const { session, audio, allSessions } = current;
        return {
          status: 'ready',
          session,
          audio,
          comparison: compareAttempts(session, selectBaseline(session, allSessions)),
          playback,
          onRepeat: () => repeatQuestion(session),
          onDelete: () => confirmDelete(session),
        };
      }
    }
  }

  function repeatQuestion(session: InterviewSession) {
    // Pop back to the existing Home tab rather than stacking a second tab navigator.
    // A fresh `attempt` value tells the recorder to start over for this question.
    router.dismissTo({
      pathname: '/',
      params: { questionId: session.questionId, attempt: String(Date.now()) },
    });
  }

  function confirmDelete(session: InterviewSession) {
    Alert.alert('Delete session?', 'This removes the saved transcript, metrics, and audio copy.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            // `false` means it was already gone, which is the outcome the user wanted.
            await getCurrentUserHistorySource().remove(session.id);
            router.back();
          } catch (error) {
            Alert.alert('Could not delete session', historyErrorMessage(error, 'Please try again.'));
          }
        },
      },
    ]);
  }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.color.canvas },
  screen: { flexGrow: 1, gap: t.spacing.md, padding: 20 },
});
