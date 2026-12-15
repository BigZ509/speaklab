import { setAudioModeAsync } from 'expo-audio';

/**
 * The single audio mode the app uses everywhere: record and play, audible in
 * silent mode. Every screen uses the same mode because on iOS switching to a
 * playback-only mode stops any active recorder.
 */
export const APP_AUDIO_MODE = { playsInSilentMode: true, allowsRecording: true } as const;

let configured: Promise<boolean> | null = null;

/** Applies APP_AUDIO_MODE once; resolves false (and retries next time) if the system refuses. */
export function configureAudioSession(): Promise<boolean> {
  configured ??= setAudioModeAsync(APP_AUDIO_MODE).then(
    () => true,
    () => {
      configured = null;
      return false;
    },
  );
  return configured;
}
