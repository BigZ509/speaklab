import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import useAudioRecording from '../../hooks/use-audio-recording';
import { useResetOnRepeat, useSaveAttemptToHistory } from '@/hooks/use-attempt-history';
import { useRecordingPlayback } from '@/hooks/use-recording-playback';
import { AnalysisResultView } from '@/components/practice/analysis-result-view';
import { mapLiveAnalysisResult, type AnalysisResult } from '@/components/practice/analysis-result';
import { AttemptComparisonTable } from '@/components/practice/attempt-comparison-table';
import type { EvidencePlaybackView } from '@/components/practice/evidence/evidence-panel';
import { PracticeSession } from '@/components/practice/practice-session';
import { getQuestionById } from '@/components/practice/questions';
import { RecordingControl } from '@/components/practice/recording-control';
import { RecordingReviewBar } from '@/components/practice/recording-review-bar';
import type { AttemptComparison } from '@/components/practice/session-history';
import { SubmissionState } from '@/components/practice/submission-state';
import { practiceTokens } from '@/components/practice/tokens';
import { pace } from '@/speechEngine/pace';

/** The Home practice screen: record an answer, submit it, then review the results. */
export function RecordButton() {
  const { questionId, attempt } = useLocalSearchParams<{ questionId?: string; attempt?: string }>();
  const question = getQuestionById(questionId);
  const recording = useAudioRecording();
  const playback = useRecordingPlayback(recording.recordingAudio);

  const { transcriptText, fillerResults } = recording;
  const analysisResult = useMemo(
    () => mapLiveAnalysisResult(
      transcriptText ?? { text: '', words: [] },
      fillerResults,
      transcriptText ? pace(transcriptText) : null,
    ),
    [transcriptText, fillerResults],
  );

  useResetOnRepeat(attempt, recording.resetSession);
  const { comparison, saveFailed } = useSaveAttemptToHistory({
    // One successful submission = one recording answered for one question.
    attemptKey: recording.isSubmitted ? `${question.id}|${recording.recordingAudio ?? 'no-audio'}` : null,
    question,
    analysis: analysisResult,
    durationSeconds: recording.recordingDurationSeconds,
    audioUri: recording.recordingAudio,
  });

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.screen}>
        {recording.isSubmitted ? (
          <ResultsSection
            result={analysisResult}
            playback={playback.evidence}
            comparison={comparison}
            saveFailed={saveFailed}
            onPracticeAgain={recording.startRecording}
          />
        ) : (
          <PracticeSession prompt={question.text}>
            {recording.hasMicrophonePermission === false && (
              <SubmissionState type="permission" onRetry={recording.startRecording} />
            )}

            {recording.hasMicrophonePermission !== false && !recording.recordingAudio && (
              <RecordingControl
                isRecording={recording.isRecording}
                elapsedSeconds={recording.recordingDurationSeconds}
                onPress={recording.isRecording ? recording.stopRecording : recording.startRecording}
              />
            )}

            {recording.recordingAudio && !recording.isRecording && (
              <RecordingReviewBar
                submitting={recording.submissionStatus === 'submitting'}
                onReplay={playback.replay}
                onReplace={recording.startRecording}
                onSubmit={recording.submitRecording}
              />
            )}

            {recording.submissionStatus === 'submitting' && <SubmissionState type="submitting" />}

            {recording.submissionStatus === 'error' && (
              <SubmissionState
                type="error"
                message={recording.submissionError ?? undefined}
                onRetry={recording.submitRecording}
              />
            )}
          </PracticeSession>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

type ResultsSectionProps = {
  result: AnalysisResult;
  playback: EvidencePlaybackView;
  comparison: AttemptComparison | null;
  saveFailed: boolean;
  onPracticeAgain: () => void;
};

function ResultsSection({ result, playback, comparison, saveFailed, onPracticeAgain }: ResultsSectionProps) {
  return (
    <View style={styles.results}>
      <AnalysisResultView result={result} playback={playback} />
      {comparison && <AttemptComparisonTable comparison={comparison} />}
      {saveFailed && <Text style={styles.saveNote}>This attempt wasn’t saved to history.</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Practice again"
        onPress={onPracticeAgain}
        style={styles.again}>
        <Text style={styles.againText}>Practice again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: practiceTokens.color.canvas },
  screen: {
    flexGrow: 1,
    gap: practiceTokens.spacing.md,
    paddingBottom: practiceTokens.spacing.xxl,
    paddingHorizontal: 20,
    paddingTop: practiceTokens.spacing.xs,
  },
  results: { gap: practiceTokens.spacing.md },
  again: {
    alignItems: 'center',
    backgroundColor: practiceTokens.color.primary,
    borderRadius: practiceTokens.radius.card,
    justifyContent: 'center',
    minHeight: 56,
  },
  againText: { color: practiceTokens.color.onPrimary, ...practiceTokens.type.label },
  saveNote: { color: practiceTokens.color.textSecondary, fontSize: 13, lineHeight: 18 },
});
