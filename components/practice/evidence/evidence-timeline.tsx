import { StyleSheet, Text, View } from 'react-native';
import { practiceTokens as t } from '../tokens';
import { formatSecondsMs } from './evidence-format';
import type { EvidenceItem, EvidenceKind } from './evidence-model';

const LANES: { kind: EvidenceKind; label: string; color: string }[] = [
  { kind: 'filler', label: 'Fillers', color: t.color.primary },
  { kind: 'repetition', label: 'Repeats', color: '#8A4FB8' },
  { kind: 'pause', label: 'Pauses', color: t.color.textSecondary },
];

type EvidenceTimelineProps = {
  items: readonly EvidenceItem[];
  durationMs: number;
  positionMs: number | null;
  selectedId: string | null;
};

/**
 * Visual overview of where events fall in the recording: one lane per kind,
 * so close events don't stack. Not interactive and hidden from screen readers;
 * the event cards below are the accessible way to play each event.
 */
export function EvidenceTimeline({ items, durationMs, positionMs, selectedId }: EvidenceTimelineProps) {
  const percent = (ms: number) => `${Math.min(100, Math.max(0, (ms / durationMs) * 100))}%` as const;

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.timeline}>
      {LANES.map(lane => (
        <View key={lane.kind} style={styles.laneRow}>
          <Text style={styles.laneLabel}>{lane.label}</Text>
          <View style={styles.track}>
            {items.map(item => {
              if (item.kind !== lane.kind || item.timing.timeStatus !== 'known') return null;
              return (
                <View
                  key={item.id}
                  style={[
                    styles.marker,
                    { backgroundColor: lane.color, left: percent(item.timing.startMs), width: percent(item.timing.endMs - item.timing.startMs) },
                    item.id === selectedId && styles.markerSelected,
                  ]}
                />
              );
            })}
            {positionMs !== null && <View style={[styles.playhead, { left: percent(positionMs) }]} />}
          </View>
        </View>
      ))}
      <View style={styles.scale}>
        <Text style={styles.scaleText}>0 s</Text>
        <Text style={styles.scaleText}>{formatSecondsMs(durationMs)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  timeline: { gap: 6 },
  laneRow: { alignItems: 'center', flexDirection: 'row', gap: t.spacing.xs },
  laneLabel: { color: t.color.textSecondary, fontSize: 11, lineHeight: 14, width: 56 },
  track: {
    backgroundColor: t.color.surfaceSubtle,
    borderRadius: 4,
    flex: 1,
    height: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  marker: { borderRadius: 3, bottom: 2, minWidth: 4, position: 'absolute', top: 2 },
  markerSelected: { borderColor: t.color.text, borderWidth: 2, bottom: 0, top: 0 },
  playhead: { backgroundColor: t.color.error, bottom: 0, position: 'absolute', top: 0, width: 2 },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 64 },
  scaleText: { color: t.color.textSecondary, fontSize: 11, lineHeight: 14 },
});
