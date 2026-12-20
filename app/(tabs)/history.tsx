import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HistoryListView, type HistoryListState } from '@/components/practice/history-list-view';
import type { InterviewSession } from '@/components/practice/session-history';
import { getCurrentUserHistorySource } from '@/components/practice/session-history-runtime';
import {
  historyErrorMessage,
  isValidEntry,
  SessionHistoryReadError,
} from '@/components/practice/session-history-store';
import { practiceTokens as t } from '@/components/practice/tokens';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string; unreadable: boolean }
  | { status: 'ready'; sessions: InterviewSession[]; corruptCount: number };

export default function HistoryScreen() {
  const router = useRouter();
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });

  const loadHistory = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const { entries } = await getCurrentUserHistorySource().loadAll();
      setLoad({
        status: 'ready',
        sessions: entries.filter(isValidEntry).map(entry => entry.session),
        corruptCount: entries.filter(entry => !isValidEntry(entry)).length,
      });
    } catch (error) {
      setLoad({
        status: 'error',
        message: historyErrorMessage(error),
        unreadable: error instanceof SessionHistoryReadError,
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  function toViewState(current: LoadState): HistoryListState {
    switch (current.status) {
      case 'loading':
        return current;
      case 'error':
        return {
          status: 'error',
          message: current.message,
          onRetry: () => void loadHistory(),
          onClearHistory: current.unreadable ? () => confirmClear(loadHistory) : undefined,
        };
      case 'ready':
        return {
          ...current,
          onOpenSession: id => router.push({ pathname: '/session/[id]', params: { id } }),
        };
    }
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.title}>INTERVIEW HISTORY</Text>
        <HistoryListView state={toViewState(load)} />
      </ScrollView>
    </SafeAreaView>
  );
}

function confirmClear(reload: () => Promise<void>) {
  Alert.alert(
    'Clear saved history?',
    'This permanently removes every saved attempt and audio copy on this device.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            await getCurrentUserHistorySource().clearAll();
          } catch {
            Alert.alert('Could not clear history', 'Please try again.');
          }
          await reload();
        },
      },
    ],
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.color.canvas },
  screen: { flexGrow: 1, gap: t.spacing.md, padding: 20 },
  title: { color: t.color.textSecondary, fontSize: 11, fontWeight: '600', letterSpacing: 2.2 },
});
