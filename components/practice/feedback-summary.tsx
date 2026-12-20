import { StyleSheet, Text, View } from 'react-native';
import { fillerSummaryCopy } from './feedback';
import { practiceSharedStyles, practiceTokens } from './tokens';

/** The filler count. Each occurrence, with its timing and source, is in the evidence panel. */
export function FeedbackSummary({ count }: { count: number }) {
  const copy = fillerSummaryCopy(count);
  const label = count === 0 ? copy : `${count} ${copy}`;

  return (
    <View style={[practiceSharedStyles.card, styles.card]}>
      <View style={styles.summaryRule} />
      <Text style={practiceSharedStyles.label}>FILLER WORDS</Text>
      <View accessible accessibilityLabel={label} style={styles.summary}>
        <Text style={styles.count}>{count}</Text>
        <Text style={styles.copy}>{copy}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: practiceTokens.spacing.lg },
  summaryRule: {
    backgroundColor: practiceTokens.color.primary,
    height: 3,
    marginBottom: practiceTokens.spacing.md,
    width: 28,
  },
  summary: {
    alignItems: 'baseline',
    flexDirection: 'row',
    gap: practiceTokens.spacing.sm,
    marginTop: practiceTokens.spacing.xs,
  },
  count: { color: practiceTokens.color.text, ...practiceTokens.type.title },
  copy: { color: practiceTokens.color.textSecondary, ...practiceTokens.type.body, flex: 1 },
});
