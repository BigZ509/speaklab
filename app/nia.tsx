import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { NiaApp } from '@/components/nia/NiaApp';
import type { Beat, Session, Trouble, Turn } from '@/components/nia/flow';

/**
 * Development preview of the Nia interview.
 * For design review, open any moment directly, for example `/nia?at=ask&t=1.4`.
 */
export default function NiaRoute() {
  const q = useLocalSearchParams<{ at?: Beat; turn?: Turn; trouble?: Trouble; story?: string; t?: string; length?: string }>();
  if (!__DEV__) return <Redirect href="/login" />;
  const start: Partial<Session> = {};
  if (q.at) {
    start.beat = q.at;
    start.job = q.at === 'job' ? '' : 'Support team lead';
    start.first = Number(q.story ?? 0);
    if (q.at === 'end') Object.assign(start, { practices: 3, kept: [{ story: 0, retried: true }, { story: 1, retried: false }] });
  }
  if (q.turn) start.turn = q.turn;
  if (q.trouble) start.trouble = q.trouble;
  if (q.length === '1') start.length = 1;
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <NiaApp start={start} frozenAt={q.t === undefined ? undefined : Number(q.t)} />
    </>
  );
}
