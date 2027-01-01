import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { configureAudioSession } from '@/utils/audio-session';
import { Quiet } from './parts';
import type { Moment } from './story';

// Transcript times can clip the first and last sound of a sentence.
const PAD = 0.15;
const LOAD_LIMIT = 4000;
const STALLED = 1200;
let stopOther: (() => void) | null = null;

/** Plays the candidate's own voice: one sentence, or several recordings in a row. */
export function Hear({ label, moments }: { label: string; moments: Moment[] }) {
  const [state, setState] = useState<'idle' | 'playing' | 'missing'>('idle');
  const stopThis = useRef<(() => void) | null>(null);
  useEffect(() => () => stopThis.current?.(), []);

  const play = useCallback(async () => {
    stopOther?.();
    let player: AudioPlayer | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let index = 0;
    const stop = (next: 'idle' | 'missing' = 'idle') => {
      clearInterval(timer);
      player?.remove();
      player = null;
      if (stopOther === stop) stopOther = null;
      stopThis.current = null;
      setState(next);
    };
    stopOther = stop;
    stopThis.current = stop;
    setState('playing');
    await configureAudioSession();

    const open = () => {
      const { uri, from, to } = moments[index];
      const opened = Date.now();
      let started = false;
      let moved = { position: -1, at: opened };
      try {
        player = createAudioPlayer({ uri });
      } catch {
        return stop('missing');
      }
      timer = setInterval(() => {
        if (!player) return;
        if (!started) {
          if (player.isLoaded) {
            started = true;
            player.seekTo(Math.max(0, from - PAD)).then(() => player?.play(), () => stop('missing'));
          } else if (Date.now() - opened > LOAD_LIMIT) stop('missing');
          return;
        }
        const end = Math.min(to + PAD, player.duration || Infinity);
        if (player.currentTime !== moved.position) moved = { position: player.currentTime, at: Date.now() };
        // A call can cut playback short, so a clip that stops moving also counts as over.
        if (player.currentTime < end - 0.03 && Date.now() - moved.at < STALLED) return;
        clearInterval(timer);
        player.remove();
        index += 1;
        if (index < moments.length) open();
        else stop();
      }, 50);
    };
    if (stopThis.current === stop) open();
  }, [moments]);

  if (!moments.length) return null;
  if (state === 'missing') return <Quiet icon="volume-x" label="That recording isn’t on this phone" onPress={play} style={styles.hear} />;
  return (
    <Quiet
      icon={state === 'playing' ? 'square' : 'play'}
      label={state === 'playing' ? 'Stop' : label}
      onPress={state === 'playing' ? () => stopThis.current?.() : play}
      style={styles.hear}
    />
  );
}

const styles = StyleSheet.create({
  hear: { alignSelf: 'flex-start', justifyContent: 'flex-start', marginBottom: -8 },
});
