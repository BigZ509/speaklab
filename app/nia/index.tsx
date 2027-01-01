import { useLocalSearchParams } from 'expo-router';
import type { Beat, Session, Trouble, Turn } from '@/components/nia/flow';
import { NiaApp, type NiaAppProps } from '@/components/nia/NiaApp';
import { sample } from '@/components/nia/story';

/**
 * Home and the interview.
 * For design review, `at` holds one moment still, for example `/nia?at=coach&t=9`.
 */
export default function Practice() {
  const q = useLocalSearchParams<{
    at?: Beat;
    turn?: Turn;
    trouble?: Trouble;
    t?: string;
  }>();
  return <NiaApp preview={q.at ? previewOf(q.at, q) : undefined} />;
}

function previewOf(
  beat: Beat,
  { turn, trouble, t }: { turn?: Turn; trouble?: Trouble; t?: string },
): NiaAppProps['preview'] {
  const start: Partial<Session> = { beat, story: sample };
  if (turn) start.turn = turn;
  if (trouble) start.trouble = trouble;
  if (beat === 'cleared') start.fixed = true;
  if (beat === 'end') start.kept = [{ story: sample, retried: true, dropped: false }];
  return { start, frozenAt: t === undefined ? undefined : Number(t) };
}
