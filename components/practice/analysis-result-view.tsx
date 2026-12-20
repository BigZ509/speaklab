import { StyleSheet, View } from 'react-native';
import { AnalysisDetails } from './analysis-details';
import { isAnalysisResult } from './analysis-result';
import { EvidencePanel, NO_PLAYBACK, type EvidencePlaybackView } from './evidence/evidence-panel';
import { evidenceFromAnalysisResult } from './evidence/evidence-model';
import { FeedbackSummary } from './feedback-summary';
import { ResultsHeader } from './results-header';
import { SubmissionState } from './submission-state';
import { practiceTokens } from './tokens';
import { TranscriptPanel } from './transcript-panel';

type AnalysisResultViewProps = {
  result: unknown;
  /** The screen's recording playback. Without it, evidence is shown but can't be played. */
  playback?: EvidencePlaybackView;
};

export function AnalysisResultView({ result, playback = NO_PLAYBACK }: AnalysisResultViewProps) {
  if (!isAnalysisResult(result)) {
    return <SubmissionState type="error" message="These results could not be displayed." />;
  }

  if (result.status === 'error') {
    return <SubmissionState type="error" message={result.errorMessage} />;
  }

  return (
    <View style={styles.results}>
      <ResultsHeader />

      {result.status === 'success' && <FeedbackSummary count={result.fillerEvents.length} />}

      <TranscriptPanel
        transcript={result.transcript.text}
        words={result.transcript.words}
        fillerEvents={result.fillerEvents}
      />

      {result.status === 'success' && (
        <EvidencePanel model={evidenceFromAnalysisResult(result)} playback={playback} />
      )}

      <AnalysisDetails result={result} />
    </View>
  );
}

const styles = StyleSheet.create({
  results: { gap: practiceTokens.spacing.md },
});
