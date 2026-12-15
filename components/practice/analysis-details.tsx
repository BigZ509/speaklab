import { StyleSheet, Text, View } from 'react-native';
import type { AnalysisResult, AnalysisValues, PaceWindow } from './analysis-result';
import { practiceSharedStyles, practiceTokens } from './tokens';

/** Pace, pause and model details. Individual pauses are listed in the evidence panel. */
export function AnalysisDetails({ result }: { result: AnalysisResult }) {
  return (
    <View style={[practiceSharedStyles.card, styles.details]}>
      <Detail label="SPEAKING PACE" copy={availabilityCopy(result.pace, formatPace)} />
      <Detail label="PAUSES" copy={pauseCopy(result.pauses)} />
      <Detail label="TRANSCRIPTION MODEL" copy={sourceCopy(result)} />
    </View>
  );
}

function Detail({ label, copy }: { label: string; copy: string }) {
  return (
    <View style={styles.detail}>
      <Text style={practiceSharedStyles.label}>{label}</Text>
      <Text style={styles.detailCopy}>{copy}</Text>
    </View>
  );
}

function availabilityCopy<T>(data: AnalysisValues<T>, format: (value: T) => string): string {
  if (data.status === 'unavailable') return 'Not available yet.';
  if (data.values.length === 0) return 'No events returned.';
  return data.values.map(format).join(', ');
}

function pauseCopy(pauses: AnalysisResult['pauses']): string {
  if (pauses.status === 'unavailable') return 'Not available yet.';
  const count = pauses.values.length;
  if (count === 0) return 'No pauses returned.';
  return `${count} ${count === 1 ? 'pause' : 'pauses'} — listed in the evidence above.`;
}

function formatPace(value: PaceWindow): string {
  return value.wordsPerMinute === null ? 'Pace timing unavailable.' : `${Math.round(value.wordsPerMinute)} words per minute`;
}

function sourceCopy(result: AnalysisResult): string {
  const details = [result.source.provider, result.source.model, result.source.modelVersion].filter(Boolean);
  return details.length > 0 ? details.join(' · ') : 'Model details are not available.';
}

const styles = StyleSheet.create({
  details: { gap: practiceTokens.spacing.md, padding: practiceTokens.spacing.lg },
  detail: { gap: practiceTokens.spacing.xs },
  detailCopy: { color: practiceTokens.color.textSecondary, ...practiceTokens.type.body },
});
