import type { Mouth } from './Nia';

/** One spoken line. `starts` has one entry per character, in seconds. */
export type Line = { text: string; starts: readonly number[]; end: number };

/** Spreads characters over stretches of speech, for a clip that came without timing. */
export function estimateTiming(parts: { text: string; from: number; to: number }[]): Line {
  const starts: number[] = [];
  parts.forEach(({ text, from, to }, part) => {
    const shown = part ? ` ${text}` : text;
    for (let i = 0; i < shown.length; i += 1) starts.push(from + ((to - from) * i) / shown.length);
  });
  return { text: parts.map((p) => p.text).join(' '), starts, end: parts[parts.length - 1].to };
}

/** How many characters Nia has reached at `time`. */
export function reached(line: Line, time: number): number {
  let count = 0;
  while (count < line.starts.length && line.starts[count] <= time) count += 1;
  return count;
}

const shapes: [RegExp, Mouth][] = [
  [/[mbp]/, 'rest'],
  [/[fv]/, 'teeth'],
  [/[ouw]/, 'round'],
  [/[ai]/, 'wide'],
  [/[ey]/, 'mid'],
  [/[a-z]/, 'small'],
];

/** The mouth for the sound at `time`. Closed in pauses, before the line and after it. */
export function mouthAt(line: Line, time: number): Mouth {
  const index = reached(line, time) - 1;
  if (index < 0 || time >= line.end) return 'rest';
  const letter = line.text[index].toLowerCase();
  const match = shapes.find(([pattern]) => pattern.test(letter));
  if (match) return match[1];
  // A space or comma: hold a small shape through a quick one, close on a real pause.
  const length = (line.starts[index + 1] ?? line.end) - line.starts[index];
  return length > 0.09 ? 'rest' : 'small';
}

/** A clip can be a hair shorter than its timing data, or stop early when a call comes in. */
const END_SLACK = 0.05;
const STALL_MS = 1500;

/** Whether a line is over, so a clip that stops short can never hold up the conversation. */
export function lineEnded(
  line: Line,
  time: number,
  clip?: { duration: number; stalledFor: number },
): boolean {
  if (time >= line.end) return true;
  if (!clip) return false;
  return (clip.duration > 0 && time >= clip.duration - END_SLACK) || clip.stalledFor >= STALL_MS;
}

export type Word = { text: string; said: boolean };

/** Caption words, each marked once Nia starts saying it. */
export function captionWords(line: Line, time: number): Word[] {
  const count = reached(line, time);
  let at = 0;
  return line.text.split(' ').map((text) => {
    const said = at < count;
    at += text.length + 1;
    return { text, said };
  });
}
