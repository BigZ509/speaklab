import { StyleSheet, Text, View } from 'react-native';
import { SubmissionState } from './submission-state';
import { ResultsHeader } from './results-header';
import { FeedbackSummary } from './feedback-summary';
import { TranscriptPanel } from './transcript-panel';
import { isAnalysisResult } from './analysis-result';
import type { AnalysisResult, AnalysisValues, PaceWindow, PauseEvent } from './analysis-result';
import { practiceSharedStyles, practiceTokens } from './tokens';

export function AnalysisResultView({ result }: { result: unknown }) {
  if (!isAnalysisResult(result)) {
    return <SubmissionState type="error" message="These results could not be displayed." />;
  }

  if (result.status === 'error') {
    return <SubmissionState type="error" message={result.errorMessage} />;
  }

  return <View style={styles.results}>
    <ResultsHeader />
    {result.status === 'success' && <FeedbackSummary fillerEvents={result.fillerEvents} />}
    <TranscriptPanel transcript={result.transcript.text} words={result.transcript.words} fillerEvents={result.fillerEvents} />
    <View style={[practiceSharedStyles.card, styles.details]}>
      <View style={styles.detail}>
        <Text style={practiceSharedStyles.label}>SPEAKING PACE</Text>
        <Text style={styles.detailCopy}>{availabilityCopy(result.pace, formatPace)}</Text>
      </View>
      <View style={styles.detail}>
        <Text style={practiceSharedStyles.label}>PAUSES</Text>
        <Text style={styles.detailCopy}>{availabilityCopy(result.pauses, formatPause)}</Text>
      </View>
      <View style={styles.detail}>
        <Text style={practiceSharedStyles.label}>TRANSCRIPTION MODEL</Text>
        <Text style={styles.detailCopy}>{sourceCopy(result)}</Text>
      </View>
    </View>
  </View>;
}

function availabilityCopy<T>(data: AnalysisValues<T>, format: (value: T) => string): string {
  if (data.status === 'unavailable') return 'Not available yet.';
  if (data.values.length === 0) return 'No events returned.';
  return data.values.map(format).join(', ');
}

function formatPace(value: PaceWindow): string {
  return value.wordsPerMinute === null ? 'Pace timing unavailable.' : `${Math.round(value.wordsPerMinute)} words per minute`;
}

function formatPause(value: PauseEvent): string {
  if (value.start === null || value.end === null) return 'Pause timing unavailable.';
  return `${value.start.toFixed(1)}–${value.end.toFixed(1)} s`;
}

function sourceCopy(result: AnalysisResult): string {
  const details = [result.source.provider, result.source.model, result.source.modelVersion].filter(Boolean);
  return details.length > 0 ? details.join(' · ') : 'Model details are not available.';
}

const styles = StyleSheet.create({
  results: { gap: practiceTokens.spacing.md },
  details: { padding: practiceTokens.spacing.lg, gap: practiceTokens.spacing.md },
  detail: { gap: practiceTokens.spacing.xs },
  detailCopy: { color: practiceTokens.color.textSecondary, ...practiceTokens.type.body },
});
