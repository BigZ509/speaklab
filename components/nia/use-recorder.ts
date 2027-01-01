import { AudioModule, RecordingPresets, useAudioRecorder } from 'expo-audio';
import { useCallback, useRef } from 'react';
import { configureAudioSession } from '@/utils/audio-session';

const OPTIONS = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };
// Decibels from the phone's microphone: a quiet room sits near -50, close speech near -15.
const QUIET = -48;
const LOUD = -14;

export type Recorder = {
  /** Asks for the microphone if needed. False means the person has it turned off. */
  start: () => Promise<boolean>;
  /** Ends the recording and returns where it is, or null when there is none. */
  stop: () => Promise<string | null>;
  /** How loud the person is right now, from 0 to 1. */
  level: () => number;
};

export function useRecorder(): Recorder {
  const recorder = useAudioRecorder(OPTIONS);
  const starting = useRef<Promise<boolean> | null>(null);

  const start = useCallback(() => {
    starting.current = (async () => {
      const { granted } = await AudioModule.requestRecordingPermissionsAsync();
      if (!granted) return false;
      await configureAudioSession();
      await recorder.prepareToRecordAsync();
      recorder.record();
      return true;
    })();
    return starting.current;
  }, [recorder]);

  const stop = useCallback(async () => {
    // A quick tap on "I'm done" can arrive before the recorder is ready.
    const started = await starting.current?.catch(() => false);
    starting.current = null;
    if (!started) return null;
    await recorder.stop();
    return recorder.uri;
  }, [recorder]);

  const level = useCallback(() => {
    try {
      const decibels = recorder.getStatus().metering ?? -160;
      return Math.min(1, Math.max(0, (decibels - QUIET) / (LOUD - QUIET)));
    } catch {
      return 0;
    }
  }, [recorder]);

  return { start, stop, level };
}
