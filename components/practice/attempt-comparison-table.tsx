import { StyleSheet, Text, View } from 'react-native';
import {
  formatMetricValue,
  formatSignedDelta,
  type AttemptComparison,
  type MetricValue,
} from './session-history';
import { practiceTokens as t } from './tokens';

const NO_PRIOR_ATTEMPT = '—';

function MetricCell({ metric, unit }: { metric: MetricValue; unit: string }) {
  const unavailable = metric.status !== 'available';
  return (
    <Text
      accessibilityHint={unavailable ? metric.reason : undefined}
      style={[styles.cell, styles.numCol, unavailable && styles.muted]}>
      {formatMetricValue(metric, unit)}
    </Text>
  );
}

export function AttemptComparisonTable({ comparison }: { comparison: AttemptComparison }) {
  const { baseline, rows, measuredDifferently } = comparison;

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>ATTEMPT COMPARISON</Text>
      {baseline === null ? (
        <Text style={styles.notice}>
          No prior completed attempt for this question yet. Raw values are shown as your baseline.
        </Text>
      ) : (
        <Text style={styles.notice}>
          Compared against prior attempt on {new Date(baseline.recordedAt).toLocaleDateString()}.
        </Text>
      )}
      {measuredDifferently && (
        <Text style={styles.note}>
          Measured differently: model or schema version changed between attempts.
        </Text>
      )}

      <View style={styles.headerRow}>
        <Text style={[styles.cell, styles.metricCol, styles.headerText]}>Metric</Text>
        <Text style={[styles.cell, styles.numCol, styles.headerText]}>Previous</Text>
        <Text style={[styles.cell, styles.numCol, styles.headerText]}>This attempt</Text>
        <Text style={[styles.cell, styles.numCol, styles.headerText]}>Δ</Text>
      </View>

      {rows.map(row => (
        <View key={row.key} style={styles.row}>
          <Text style={[styles.cell, styles.metricCol, styles.metricLabel]}>{row.label}</Text>
          {baseline === null ? (
            <Text style={[styles.cell, styles.numCol, styles.muted]}>{NO_PRIOR_ATTEMPT}</Text>
          ) : (
            <MetricCell metric={row.previous} unit={row.unit} />
          )}
          <MetricCell metric={row.current} unit={row.unit} />
          <Text style={[styles.cell, styles.numCol, row.delta === null && styles.muted]}>
            {formatSignedDelta(row.delta, row.unit)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: t.color.surface,
    borderColor: t.color.border,
    borderRadius: t.radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: t.spacing.xs,
    padding: t.spacing.md,
  },
  heading: {
    color: t.color.textSecondary,
    ...t.type.label,
    letterSpacing: 1.4,
  },
  notice: {
    color: t.color.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  note: {
    color: t.color.primary,
    fontSize: 13,
    lineHeight: 18,
  },
  headerRow: {
    borderBottomColor: t.color.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    marginTop: t.spacing.xs,
    paddingBottom: 6,
  },
  headerText: {
    color: t.color.textSecondary,
    fontWeight: '600',
  },
  row: {
    borderBottomColor: t.color.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    paddingVertical: 8,
  },
  cell: {
    color: t.color.text,
    fontSize: 13,
    lineHeight: 18,
  },
  metricCol: {
    flex: 1.4,
  },
  metricLabel: {
    fontWeight: '500',
  },
  numCol: {
    flex: 1,
    textAlign: 'right',
  },
  muted: {
    color: t.color.textSecondary,
  },
});
