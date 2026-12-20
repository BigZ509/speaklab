import { Pressable, StyleSheet, Text, View } from 'react-native';
import { practiceSharedStyles, practiceTokens as t } from '../tokens';
import { EvidenceCard } from './evidence-card';
import type { EvidenceModel } from './evidence-model';
import { activeItemIds, resolveSeekAction, type PlaybackStatus } from './evidence-playback';
import { EvidenceTimeline } from './evidence-timeline';

/** Everything the panel needs from playback; produced by useEvidencePlayback. */
export type EvidencePlaybackView = {
  status: PlaybackStatus;
  positionMs: number | null;
  playing: boolean;
  selectedId: string | null;
  onSeek?: (itemId: string, targetSeconds: number) => void;
  onPause?: () => void;
  onRetry?: () => void;
  /** Plays the whole recording from the start (the screen's own Play button, not an event). */
  onPlayFromStart?: () => void;
};

/** For screens with no recording to play (e.g. previews of results only). */
export const NO_PLAYBACK: EvidencePlaybackView = {
  status: { status: 'unavailable', reason: 'none' },
  positionMs: null,
  playing: false,
  selectedId: null,
};

export function EvidencePanel({ model, playback }: { model: EvidenceModel; playback: EvidencePlaybackView }) {
  return (
    <View style={[practiceSharedStyles.card, styles.card]}>
      <Text style={practiceSharedStyles.label}>EVIDENCE</Text>
      <Text style={styles.intro}>
        Detected events you can check against the recording. These are model and rule outputs, not a coaching
        assessment — no interpretation was generated.
      </Text>
      <EvidenceBody model={model} playback={playback} />
    </View>
  );
}

function EvidenceBody({ model, playback }: { model: EvidenceModel; playback: EvidencePlaybackView }) {
  if (model.status === 'invalid') {
    return <Text style={styles.error}>Evidence couldn’t be displayed for this result.</Text>;
  }
  if (model.items.length === 0) {
    return <Text style={styles.muted}>No filler, repetition or pause events were detected.</Text>;
  }

  const { items } = model;
  const timedCount = items.filter(item => item.timing.timeStatus === 'known').length;
  const scaleMs = model.durationMs ?? (playback.status.status === 'ready' ? playback.status.durationMs : null);
  const active = new Set(activeItemIds(items, playback.playing ? playback.positionMs : null));

  return (
    <>
      <PlaybackStatusRow playback={playback} />

      {timedCount === 0 ? (
        <Text style={styles.muted}>None of these events have timestamps, so they can’t be played.</Text>
      ) : scaleMs !== null ? (
        <EvidenceTimeline items={items} durationMs={scaleMs} positionMs={playback.positionMs} selectedId={playback.selectedId} />
      ) : null}

      <View style={styles.list}>
        {items.map(item => (
          <EvidenceCard
            key={item.id}
            item={item}
            action={resolveSeekAction(item, playback.status)}
            selected={item.id === playback.selectedId}
            active={active.has(item.id)}
            onSeek={playback.onSeek}
          />
        ))}
      </View>
    </>
  );
}

function PlaybackStatusRow({ playback }: { playback: EvidencePlaybackView }) {
  const { status } = playback;

  if (status.status === 'failed') {
    return (
      <View style={styles.statusRow}>
        <Text style={styles.error}>
          {status.reason === 'seek-failed'
            ? 'Jumping to a moment isn’t supported here.'
            : 'The recording couldn’t be played.'}
        </Text>
        {playback.onRetry && <SmallButton label="Try again" onPress={playback.onRetry} />}
      </View>
    );
  }
  if (status.status === 'loading') return <Text style={styles.muted}>Loading audio…</Text>;
  if (status.status === 'ready' && playback.playing && playback.onPause) {
    return (
      <View style={styles.statusRow}>
        <Text style={styles.muted}>Playing</Text>
        <SmallButton label="Pause" onPress={playback.onPause} />
      </View>
    );
  }
  return null;
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.smallButton}>
      <Text style={styles.smallButtonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: t.spacing.sm, padding: t.spacing.lg },
  intro: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  muted: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  error: { color: t.color.error, flexShrink: 1, fontSize: 13, lineHeight: 18 },
  list: { gap: t.spacing.xs },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: t.spacing.sm, justifyContent: 'space-between' },
  smallButton: {
    alignItems: 'center',
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: t.spacing.md,
  },
  smallButtonText: { color: t.color.text, ...t.type.label },
});
