import { transcribeAudio } from "@/services/transcription-services";
import { errorHandling } from "@/utils/handle-error";
import { configureAudioSession } from "@/utils/audio-session";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { fillerAnalyzer } from "@/speechEngine/fillers";
import { TranscriptResults } from "@/scripts/types/types";

type SubmissionStatus = "idle" | "submitting" | "success" | "error";

/**
 * Records one answer and submits it for transcription and filler analysis.
 * Playing the recording back is handled by useRecordingPlayback.
 */
export default function useAudioRecording() {
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState<string | null>(null);
  const [recordingDurationSeconds, setRecordingDurationSeconds] = useState(0);
  const [hasMicrophonePermission, setHasMicrophonePermission] = useState<boolean | null>(null);

  const [submissionStatus, setSubmissionStatus] = useState<SubmissionStatus>("idle");
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [transcriptText, setTranscriptText] = useState<TranscriptResults | null>(null);
  const [fillerResults, setFillerResults] = useState<ReturnType<typeof fillerAnalyzer> | null>(null);
  const submissionInFlight = useRef(false);
  const isSubmitted = submissionStatus === "success";

  /** Forgets the current attempt: its audio, timer and results. */
  const clearAttempt = useCallback(() => {
    setRecordingAudio(null);
    setRecordingDurationSeconds(0);
    setTranscriptText(null);
    setFillerResults(null);
    setSubmissionError(null);
    setSubmissionStatus("idle");
  }, []);

  useEffect(() => {
    (async () => {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      setHasMicrophonePermission(status.granted);
      if (!status.granted) {
        Alert.alert("Permission to access microphone was denied");
      }
      await configureAudioSession();
    })();
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const startedAt = Date.now();
    const timer = setInterval(
      () => setRecordingDurationSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [isRecording]);

  const startRecording = async () => {
    // Keep the recording stable during submission.
    if (submissionInFlight.current || hasMicrophonePermission === false) return;
    try {
      clearAttempt();
      await configureAudioSession();
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
    } catch (error) {
      if (error instanceof Error) {
        errorHandling("Recording Error", error);
      }
    }
  };

  const stopRecording = async () => {
    try {
      await audioRecorder.stop();
      setRecordingAudio(audioRecorder.uri);
      setIsRecording(false);
    } catch (error) {
      if (error instanceof Error) {
        errorHandling("Failed to stop recording", error);
      }
    }
  };

  const submitRecording = async () => {
    // Block duplicate taps before the next render.
    if (!recordingAudio || isRecording || submissionInFlight.current) return;
    submissionInFlight.current = true;
    setSubmissionStatus("submitting");
    setSubmissionError(null);
    setTranscriptText(null);
    setFillerResults(null);

    try {
      const transcript = await transcribeAudio(recordingAudio);
      const fillers = fillerAnalyzer(transcript);
      // Save results after analysis succeeds.
      setTranscriptText(transcript);
      setFillerResults(fillers);
      setSubmissionStatus("success");
    } catch (error) {
      const failure = error instanceof Error
        ? error
        : new Error("Could not process your recording. Please try again.");
      setSubmissionError(failure.message);
      setSubmissionStatus("error");
      errorHandling("Could not submit recording", failure);
    } finally {
      // Allow another submission or retry.
      submissionInFlight.current = false;
    }
  };

  // Clears the previous attempt so the screen is ready for a new recording.
  // Leaves an in-progress recording or submission alone rather than discarding it.
  const resetSession = useCallback(() => {
    if (submissionInFlight.current || isRecording) return;
    clearAttempt();
  }, [clearAttempt, isRecording]);

  return {
    isRecording,
    startRecording,
    stopRecording,
    recordingAudio,
    submitRecording,
    resetSession,
    transcriptText,
    isSubmitted,
    submissionStatus,
    submissionError,
    fillerResults,
    recordingDurationSeconds,
    hasMicrophonePermission,
  };
}
