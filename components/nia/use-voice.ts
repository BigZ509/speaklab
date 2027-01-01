import { createAudioPlayer } from 'expo-audio';
import { useCallback, useEffect, useState } from 'react';
import type { Mouth } from './Nia';
import { captionWords, estimateTiming, lineEnded, mouthAt, type Word } from './speech';
import type { Spoken } from './stories';

const TICK = 40;
/** If the clip has not started by now, show her words as text instead of waiting. */
const GIVE_UP = 1200;
const READING_SECONDS_PER_LETTER = 0.045;

export type Voice = { words: Word[]; mouth: Mouth; speaking: boolean; replay: () => void };
type Frame = { key: string; index: number; time: number; audible: boolean; done: boolean };

const timingFor = (spoken: Spoken) =>
  spoken.line ??
  estimateTiming([
    { text: spoken.text, from: 0, to: spoken.text.length * READING_SECONDS_PER_LETTER },
  ]);

/**
 * Plays Nia's lines in order and reports which words she has said and the shape of her mouth.
 * The clip's own position drives both, so captions and mouth cannot drift from the sound.
 */
export function useVoice(lines: Spoken[], key: string, frozenAt?: number): Voice {
  const [round, setRound] = useState(0);
  const playKey = `${key}:${round}`;
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    if (frozenAt !== undefined || !lines.length) return;
    let index = 0;
    let player: ReturnType<typeof createAudioPlayer> | null = null;
    let began = Date.now();
    let silentFrom = 0;
    let moved = { position: 0, at: 0 };

    const open = () => {
      const { audio } = lines[index];
      began = Date.now();
      moved = { position: 0, at: began };
      silentFrom = audio === undefined ? began : 0;
      if (audio === undefined) return;
      try {
        player = createAudioPlayer(audio, { updateInterval: TICK });
        player.play();
      } catch {
        silentFrom = began;
      }
    };
    const close = () => {
      player?.remove();
      player = null;
    };

    open();
    const timer = setInterval(() => {
      const line = timingFor(lines[index]);
      const position = player?.currentTime ?? 0;
      if (!silentFrom && position === 0 && Date.now() - began > GIVE_UP) {
        silentFrom = Date.now();
        close();
      }
      if (position !== moved.position) moved = { position, at: Date.now() };
      const audible = !silentFrom;
      const time = audible ? position : (Date.now() - silentFrom) / 1000;
      const ended = lineEnded(
        line,
        time,
        player && position > 0
          ? { duration: player.duration, stalledFor: Date.now() - moved.at }
          : undefined,
      );
      const last = index === lines.length - 1;
      setFrame({ key: playKey, index, time: ended ? line.end : time, audible: audible && position > 0, done: ended && last });
      if (!ended) return;
      close();
      if (last) clearInterval(timer);
      else {
        index += 1;
        open();
      }
    }, TICK);
    return () => {
      clearInterval(timer);
      close();
    };
    // `lines` is rebuilt on render; `playKey` is what identifies them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playKey, frozenAt]);

  const replay = useCallback(() => setRound((n) => n + 1), []);
  if (!lines.length) return { words: [], mouth: 'rest', speaking: false, replay };
  const live = frame?.key === playKey ? frame : null;
  const index = frozenAt === undefined ? (live?.index ?? 0) : lines.length - 1;
  const time = frozenAt ?? live?.time ?? 0;
  const line = timingFor(lines[index]);
  const audible = frozenAt !== undefined || live?.audible;
  return {
    words: captionWords(line, time),
    mouth: audible && lines[index].line ? mouthAt(line, time) : 'rest',
    speaking: frozenAt === undefined ? !live?.done : time < line.end,
    replay,
  };
}
