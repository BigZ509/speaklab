import { StyleSheet, Text, View } from 'react-native';
import type { FillerEvent } from './analysis-result';
import { fillerSummaryCopy } from './feedback';
import { practiceSharedStyles, practiceTokens } from './tokens';

export function FeedbackSummary({ fillerEvents }: { fillerEvents: readonly FillerEvent[] }) {
  const count = fillerEvents.length;
  const copy = fillerSummaryCopy(count);
  const label = count === 0 ? copy : `${count} ${copy}`;
  return <View style={[practiceSharedStyles.card, styles.card]}>
    <View style={styles.summaryRule} />
    <Text style={practiceSharedStyles.label}>FILLER WORDS</Text>
    <View accessible accessibilityLabel={label} style={styles.summary}>
      <Text style={styles.count}>{count}</Text>
      <Text style={styles.copy}>{copy}</Text>
    </View>
    {count > 0 && <View style={styles.breakdown}>
      {fillerEvents.map((event, index) => <Text key={`${event.phrase}-${index}`} style={styles.item}>
        {event.phrase} · {formatTiming(event)}
      </Text>)}
    </View>}
  </View>;
}

function formatTiming(event: FillerEvent): string {
  if (event.start === null || event.end === null) return 'Timing unavailable';
  return `${event.start.toFixed(1)}–${event.end.toFixed(1)} s`;
}

const styles = StyleSheet.create({
  card: { padding: practiceTokens.spacing.lg },
  summaryRule: { backgroundColor: practiceTokens.color.primary, height: 3, marginBottom: practiceTokens.spacing.md, width: 28 },
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: practiceTokens.spacing.sm, marginTop: practiceTokens.spacing.xs },
  count: { color: practiceTokens.color.text, ...practiceTokens.type.title },
  copy: { color: practiceTokens.color.textSecondary, ...practiceTokens.type.body, flex: 1 },
  breakdown: { flexDirection: 'row', flexWrap: 'wrap', gap: practiceTokens.spacing.xs, marginTop: practiceTokens.spacing.md },
  item: { color: practiceTokens.color.text, backgroundColor: practiceTokens.color.surfaceSubtle, borderRadius: practiceTokens.radius.pill, paddingHorizontal: 10, paddingVertical: 6, ...practiceTokens.type.label },
});
