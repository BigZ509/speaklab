import { Pressable, StyleSheet, Text, View } from 'react-native';
import { practiceTokens as t } from '../tokens';
import {
  accessibilityLabel,
  confidenceLabel,
  formatTimeRange,
  kindLabel,
  producerLabel,
  provenanceLabel,
  uncertaintyNotes,
  unavailableCopy,
} from './evidence-format';
import type { EvidenceItem } from './evidence-model';
import type { SeekAction } from './evidence-playback';

type EvidenceCardProps = {
  item: EvidenceItem;
  action: SeekAction;
  selected: boolean;
  /** The playhead is inside this item's time span. */
  active: boolean;
  onSeek?: (itemId: string, targetSeconds: number) => void;
};

/**
 * One detected event. Playable items are full-width buttons (the primary way to
 * jump into the audio); everything else is non-interactive accessible text.
 */
export function EvidenceCard({ item, action, selected, active, onSeek }: EvidenceCardProps) {
  const content = <EvidenceCardContent item={item} action={action} selected={selected} active={active} />;
  const label = accessibilityLabel(item, action);

  if (action.enabled && onSeek) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Plays the recording from just before this moment."
        accessibilityState={{ selected }}
        onPress={() => onSeek(item.id, action.targetSeconds)}
        style={[styles.card, selected && styles.cardSelected]}>
        {content}
      </Pressable>
    );
  }

  return (
    <View accessible accessibilityLabel={label} style={[styles.card, styles.cardStatic]}>
      {content}
    </View>
  );
}

function EvidenceCardContent({ item, action, selected, active }: Omit<EvidenceCardProps, 'onSeek'>) {
  const producer = producerLabel(item.producer);
  const notes = uncertaintyNotes(item, action);

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.kind}>{kindLabel(item)}</Text>
        <Text style={styles.time}>{formatTimeRange(item.timing)}</Text>
      </View>

      {item.text !== null && <Text style={styles.quote}>“{item.text}”</Text>}

      <Text style={styles.provenance}>
        {[provenanceLabel(item), producer, confidenceLabel(item.confidence)].filter(Boolean).join(' · ')}
      </Text>

      {notes.map(note => (
        <Text key={note} style={styles.note}>{note}</Text>
      ))}

      <View style={styles.footer}>
        {action.enabled ? (
          <Text style={styles.action}>{active ? '▶ Playing' : selected ? '● Selected — tap to replay' : 'Tap to play'}</Text>
        ) : (
          action.reason !== 'timing-unknown' && <Text style={styles.unavailable}>{unavailableCopy(action.reason)}</Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: t.color.surface,
    borderColor: t.color.border,
    borderLeftWidth: 4,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
    minHeight: 48,
    padding: t.spacing.sm,
  },
  cardSelected: {
    borderColor: t.color.primary,
    borderLeftColor: t.color.primary,
  },
  cardStatic: {
    backgroundColor: t.color.canvas,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: t.spacing.xs,
  },
  kind: { color: t.color.text, ...t.type.label },
  time: { color: t.color.textSecondary, fontSize: 13, lineHeight: 20 },
  quote: { color: t.color.text, fontSize: 15, lineHeight: 21 },
  provenance: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
  note: { color: t.color.textSecondary, fontSize: 13, fontStyle: 'italic', lineHeight: 18 },
  footer: { marginTop: 2 },
  action: { color: t.color.primary, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  unavailable: { color: t.color.textSecondary, fontSize: 13, lineHeight: 18 },
});
