import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import useAudioRecording from '../../hooks/use-audio-recording';
import { useResetOnRepeat, useSaveAttemptToHistory } from '@/hooks/use-attempt-history';
import { AnalysisResultView } from '@/components/practice/analysis-result-view';
import { mapLiveAnalysisResult } from '@/components/practice/analysis-result';
import { AttemptComparisonTable } from '@/components/practice/attempt-comparison-table';
import { PracticeSession } from '@/components/practice/practice-session';
import { getQuestionById } from '@/components/practice/questions';
import { RecordingControl } from '@/components/practice/recording-control';
import { RecordingReviewBar } from '@/components/practice/recording-review-bar';
import { SubmissionState } from '@/components/practice/submission-state';
import { practiceTokens } from '@/components/practice/tokens';

export function RecordButton() {
  const { questionId, attempt } = useLocalSearchParams<{ questionId?: string; attempt?: string }>();
  const question = getQuestionById(questionId);
  const {
    isRecording,
    startRecording,
    stopRecording,
    recordingAudio,
    replayRecording,
    submitRecording,
    resetSession,
    transcriptText,
    isSubmitted,
    submissionStatus,
    submissionError,
    fillerResults,
    hasMicrophonePermission,
    recordingDurationSeconds,
  } = useAudioRecording();

  const analysisResult = useMemo(
    () => mapLiveAnalysisResult(transcriptText ?? { text: '', words: [] }, fillerResults),
    [transcriptText, fillerResults],
  );

  useResetOnRepeat(attempt, resetSession);
  const { comparison, saveFailed } = useSaveAttemptToHistory({
    // One successful submission = one recording answered for one question.
    attemptKey: isSubmitted ? `${question.id}|${recordingAudio ?? 'no-audio'}` : null,
    question,
    analysis: analysisResult,
    durationSeconds: recordingDurationSeconds,
    audioUri: recordingAudio,
  });

  return <SafeAreaView edges={['top']} style={styles.safe}>
    <ScrollView contentContainerStyle={styles.screen}>
      {isSubmitted ? <View style={styles.results}>
        <AnalysisResultView result={analysisResult} />
        {comparison && <AttemptComparisonTable comparison={comparison} />}
        {saveFailed && <Text style={styles.saveNote}>This attempt wasn’t saved to history.</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel="Practice again" onPress={startRecording} style={styles.again}>
          <Text style={styles.againText}>Practice again</Text>
        </Pressable>
      </View> : <PracticeSession prompt={question.text}>
        {hasMicrophonePermission === false && <SubmissionState type="permission" onRetry={startRecording} />}
        {hasMicrophonePermission !== false && !recordingAudio && <RecordingControl isRecording={isRecording} elapsedSeconds={recordingDurationSeconds} onPress={isRecording ? stopRecording : startRecording} />}
        {recordingAudio && !isRecording && <RecordingReviewBar submitting={submissionStatus === 'submitting'} onReplay={replayRecording} onReplace={startRecording} onSubmit={submitRecording} />}
        {submissionStatus === 'submitting' && <SubmissionState type="submitting" />}
        {submissionStatus === 'error' && <SubmissionState type="error" message={submissionError ?? undefined} onRetry={submitRecording} />}
      </PracticeSession>}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: practiceTokens.color.canvas },
  screen: { flexGrow: 1, gap: practiceTokens.spacing.md, paddingBottom: practiceTokens.spacing.xxl, paddingHorizontal: 20, paddingTop: practiceTokens.spacing.xs },
  results: { gap: practiceTokens.spacing.md },
  again: { alignItems: 'center', backgroundColor: practiceTokens.color.primary, borderRadius: practiceTokens.radius.card, justifyContent: 'center', minHeight: 56 },
  againText: { color: practiceTokens.color.onPrimary, ...practiceTokens.type.label },
  saveNote: { color: practiceTokens.color.textSecondary, fontSize: 13, lineHeight: 18 },
});
