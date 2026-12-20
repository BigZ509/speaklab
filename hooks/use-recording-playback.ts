import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Alert } from 'react-native';
import { configureAudioSession } from '@/utils/audio-session';
import { EVIDENCE_STATUS_INTERVAL_MS, useEvidencePlayback } from './use-evidence-playback';

/**
 * Plays back the answer just recorded: the review bar's replay before submitting,
 * and tap-to-seek evidence after. Recording itself is in useAudioRecording.
 */
export function useRecordingPlayback(recordingUri: string | null) {
  // A new recording gets a new player, which also drops pending seeks for the old one.
  const player = useAudioPlayer(recordingUri, { updateInterval: EVIDENCE_STATUS_INTERVAL_MS });
  const status = useAudioPlayerStatus(player);
  const evidence = useEvidencePlayback(player, recordingUri ? 'available' : 'none');

  const replay = async () => {
    if (!status.isLoaded) {
      Alert.alert('Audio is not ready yet');
      return;
    }
    await configureAudioSession();
    player.play();
  };

  return { replay, evidence };
}
