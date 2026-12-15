import { useAudioPlayer } from 'expo-audio';
import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EvidencePanel } from '@/components/practice/evidence/evidence-panel';
import { formatSecondsMs } from '@/components/practice/evidence/evidence-format';
import {
  EVIDENCE_PREVIEW_STATES,
  evidencePreview,
  type DemoAudio,
  type EvidencePreviewState,
} from '@/components/practice/evidence/evidence-preview-fixtures';
import { practiceTokens as t } from '@/components/practice/tokens';
import { EVIDENCE_STATUS_INTERVAL_MS, useEvidencePlayback } from '@/hooks/use-evidence-playback';

const DEMO_AUDIO: Record<DemoAudio, number> = {
  typical: require('@/assets/audio/evidence-demo-typical.wav'),
  'vad-conflict': require('@/assets/audio/evidence-demo-vad-conflict.wav'),
};

/**
 * Dev-only check for SL-18 (`/sl-18-preview?state=typical`): the production
 * evidence panel driven by a real player, using SL-16 fixtures and synthetic tones.
 */
export default function Sl18Preview() {
  const { state: requested } = useLocalSearchParams<{ state?: string }>();
  const [state, setState] = useState<EvidencePreviewState>(
    EVIDENCE_PREVIEW_STATES.find(s => s === requested) ?? 'typical',
  );
  const preview = evidencePreview(state);
  const player = useAudioPlayer(preview.demoAudio ? DEMO_AUDIO[preview.demoAudio] : null, {
    updateInterval: EVIDENCE_STATUS_INTERVAL_MS,
  });
  const playback = useEvidencePlayback(player, preview.audio);

  if (!__DEV__) return <Redirect href="/login" />;

  const duration = playback.status.status === 'ready' ? playback.status.durationMs : null;

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.badge}>SL-18 PREVIEW · SYNTHETIC TONES, NO VOICE</Text>

        <View style={styles.chooser}>
          {EVIDENCE_PREVIEW_STATES.map(s => (
            <Pressable
              key={s}
              accessibilityRole="button"
              accessibilityState={{ selected: state === s }}
              onPress={() => setState(s)}
              style={[styles.choice, state === s && styles.choiceActive]}>
              <Text style={[styles.choiceText, state === s && styles.choiceTextActive]}>{s}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.description}>{preview.description}</Text>
        <Text style={styles.clock}>
          {playback.positionMs !== null ? formatSecondsMs(playback.positionMs) : '—'}
          {duration !== null ? ` / ${formatSecondsMs(duration)}` : ''}
          {playback.playing ? '  ▶' : ''}
        </Text>

        <EvidencePanel model={preview.model} playback={playback} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: t.color.canvas },
  screen: { flexGrow: 1, gap: t.spacing.md, padding: 20 },
  badge: { color: t.color.error, ...t.type.label },
  chooser: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    borderColor: t.color.border,
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  choiceActive: { backgroundColor: t.color.primary, borderColor: t.color.primary },
  choiceText: { color: t.color.textSecondary, ...t.type.label },
  choiceTextActive: { color: t.color.onPrimary },
  description: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  clock: { color: t.color.text, fontVariant: ['tabular-nums'], ...t.type.label },
});
