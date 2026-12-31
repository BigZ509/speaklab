import { StyleSheet, Text, View } from 'react-native';
import { PACE_TOO_SHORT, type AnalysisResult } from './analysis-result';
import { practiceSharedStyles, practiceTokens } from './tokens';

/** Pace, pause and model details. Individual pauses are listed in the evidence panel. */
export function AnalysisDetails({ result }: { result: AnalysisResult }) {
  return (
    <View style={[practiceSharedStyles.card, styles.details]}>
      <Detail label="SPEAKING PACE" copy={paceCopy(result.pace)} />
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

/** The average matches the one in attempt comparison, so both screens agree. */
function paceCopy(pace: AnalysisResult['pace']): string {
  if (pace.status === 'unavailable') return pace.reason === PACE_TOO_SHORT ? PACE_TOO_SHORT : 'Not available yet.';
  const speeds = pace.values.map(section => section.wordsPerMinute).filter(wpm => wpm !== null);
  if (speeds.length === 0) return 'Pace timing unavailable.';
  const average = speeds.reduce((sum, wpm) => sum + wpm, 0) / speeds.length;
  const overall = `About ${Math.round(average)} words per minute.`;
  return speeds.length === 1 ? overall : `${overall} Start to finish: ${speeds.map(Math.round).join(', ')}.`;
}

function pauseCopy(pauses: AnalysisResult['pauses']): string {
  if (pauses.status === 'unavailable') return 'Not available yet.';
  const count = pauses.values.length;
  if (count === 0) return 'No pauses returned.';
  return `${count} ${count === 1 ? 'pause' : 'pauses'} — listed in the evidence above.`;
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
