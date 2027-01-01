import { useCallback, useEffect, useRef, useState, type Dispatch } from 'react';
import { AppState, Platform } from 'react-native';
import { transcribeAudio } from '@/services/transcription-services';
import type { CoachingMemory } from '@/speechEngine/coaching/coach';
import type { Action, Session } from './flow';
import { checkRetry, coachAnswers, followUpFor, heardNothing, readAnswer, wholeMoment, type Reading } from './read-answer';
import { keepRecording } from './recordings';
import { useRecorder } from './use-recorder';

const WATCH_MS = 200;
const SPEECH = 0.22;
const NUDGE_AFTER_MS = 9000;
const LONGEST_ANSWER_MS = 4 * 60_000;
/** Nia always takes a beat, even when the reply comes back quickly. */
const SHORTEST_THINK_MS = 1100;

type Work = { first?: Reading; second?: Reading; uri?: string; memory: CoachingMemory };

/** Copies the answer to lasting storage. If the phone is full, the original still works for now. */
function safely(uri: string, userId: string | null, name: string): string {
  if (!userId) return uri;
  try {
    return keepRecording(uri, userId, name);
  } catch {
    return uri;
  }
}

/**
 * Records each answer, keeps it on the phone, has it transcribed and decides what Nia says next.
 * Does nothing while `paused`, which design review uses to hold one moment still.
 */
export function useInterview(
  s: Session,
  send: Dispatch<Action>,
  { userId, memory, paused }: { userId: string | null; memory: CoachingMemory; paused: boolean },
) {
  const recorder = useRecorder();
  const work = useRef<Work>({ memory });
  const finishing = useRef(false);
  const [finalMemory, setFinalMemory] = useState(memory);
  const live = !paused;
  const storyId = s.story?.id ?? '';
  const recording = live && s.beat === 'listen' && s.trouble !== 'mic';

  // A new interview starts from what Nia already remembers.
  useEffect(() => {
    if (s.beat === 'home' || s.beat === 'pick') work.current = { memory };
  }, [memory, s.beat]);

  const finish = useCallback(async () => {
    if (!live) return send({ type: 'done' });
    if (finishing.current) return;
    finishing.current = true;
    try {
      const uri = await recorder.stop();
      work.current.uri = uri ? safely(uri, userId, `${storyId}-${s.turn}-${Date.now()}`) : undefined;
    } catch {
      work.current.uri = undefined;
    }
    finishing.current = false;
    send({ type: 'done' });
  }, [live, recorder, s.turn, send, storyId, userId]);

  useEffect(() => {
    if (!recording) return;
    let left = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    recorder.start().then(
      (allowed) => {
        if (left) return;
        if (!allowed) return send({ type: 'trouble', value: 'mic' });
        const began = Date.now();
        let lastHeard = began;
        timer = setInterval(() => {
          const now = Date.now();
          if (recorder.level() > SPEECH) {
            lastHeard = now;
            send({ type: 'trouble', value: null });
          } else if (now - lastHeard > NUDGE_AFTER_MS) send({ type: 'trouble', value: 'quiet' });
          if (now - began > LONGEST_ANSWER_MS) finish();
        }, WATCH_MS);
      },
      () => !left && send({ type: 'trouble', value: 'mic' }),
    );
    // A call or a switch to another app ends the answer, so what was said is kept.
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'background' && Platform.OS !== 'web') finish();
    });
    return () => {
      left = true;
      clearInterval(timer);
      app.remove();
      // Leaving mid-answer. After "I'm done" the recorder has already stopped.
      if (!finishing.current) recorder.stop().catch(() => {});
    };
    // `finish` changes with the same things that restart a recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, storyId, s.turn]);

  const thinking = live && s.beat === 'think' && !s.trouble;
  useEffect(() => {
    if (!thinking) return;
    let left = false;
    const began = Date.now();
    const reply = (action: Action) => {
      const wait = Math.max(0, SHORTEST_THINK_MS - (Date.now() - began));
      setTimeout(() => !left && send(action), wait);
    };
    const { uri, first, second } = work.current;
    if (!uri) {
      reply({ type: 'trouble', value: 'unheard' });
    } else {
      transcribeAudio(uri)
        .then((transcript) => {
          if (left) return;
          if (heardNothing(transcript)) return reply({ type: 'trouble', value: 'unheard' });
          const reading = readAnswer(transcript, uri);
          if (s.turn === 'first') {
            work.current = { ...work.current, first: reading, second: undefined };
            return reply({ type: 'heard', story: { followUp: followUpFor(reading, s.kept.length) } });
          }
          if (s.turn === 'follow' && first) {
            const { coached, memory: next } = coachAnswers({ first, second: reading, attemptId: storyId }, work.current.memory);
            work.current = { ...work.current, second: reading, memory: next };
            setFinalMemory(next);
            return reply({ type: 'heard', story: coached });
          }
          if (s.turn === 'retry' && first && second && s.story?.about) {
            const { fixed, cleared } = checkRetry(s.story.about, reading, first);
            return reply({
              type: 'heard',
              fixed,
              story: { cleared, retry: transcript.text.trim(), retryMoment: wholeMoment(reading) },
            });
          }
        })
        .catch(() => reply({ type: 'trouble', value: 'unsent' }));
    }
    return () => {
      left = true;
    };
    // Each answer is sent once per visit to this step, and again only after "Try again".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking, storyId, s.turn]);

  return { finish, level: recorder.level, memory: finalMemory };
}
