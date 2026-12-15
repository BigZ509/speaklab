import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HistoryListView } from '@/components/practice/history-list-view';
import { SessionDetailView } from '@/components/practice/session-detail-view';
import {
  SL14_PREVIEW_STATES,
  sl14PreviewState,
  type Sl14PreviewState,
} from '@/components/practice/session-history-fixtures';
import { practiceTokens as t } from '@/components/practice/tokens';

/**
 * Dev-only simulator check for SL-14 (`/sl-14-preview?state=list-saved`).
 * Renders the production History and Session Detail views with fixture data.
 */
export default function Sl14Preview() {
  const { state: requested } = useLocalSearchParams<{ state?: string }>();
  const [state, setState] = useState<Sl14PreviewState>(
    SL14_PREVIEW_STATES.find(s => s === requested) ?? 'list-saved',
  );

  if (!__DEV__) return <Redirect href="/login" />;

  const preview = sl14PreviewState(state);

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.badge}>SL-14 PREVIEW · FIXTURES ONLY</Text>
        <View style={styles.chooser}>
          {SL14_PREVIEW_STATES.map(s => (
            <Pressable
              key={s}
              accessibilityRole="button"
              onPress={() => setState(s)}
              style={[styles.choice, state === s && styles.choiceActive]}>
              <Text style={[styles.choiceText, state === s && styles.choiceTextActive]}>{s}</Text>
            </Pressable>
          ))}
        </View>

        {preview.screen === 'list'
          ? <HistoryListView state={preview.state} />
          : <SessionDetailView state={preview.state} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.color.canvas },
  screen: { flexGrow: 1, gap: t.spacing.md, padding: 20 },
  badge: { color: t.color.error, ...t.type.label },
  chooser: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderColor: t.color.border, borderRadius: 12, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  choiceActive: { backgroundColor: t.color.primary, borderColor: t.color.primary },
  choiceText: { color: t.color.textSecondary, ...t.type.label },
  choiceTextActive: { color: t.color.onPrimary },
});
