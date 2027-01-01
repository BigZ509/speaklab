import timing from './voice-timing.json';
import { estimateTiming, type Line } from './speech';

/**
 * Written samples. Nothing here came from a real person, and nothing is sent anywhere.
 * The first story has Jessica's recorded voice. The others show as text, which is also
 * what the app does when the voice fails.
 */
export type Spoken = { text: string; line?: Line; audio?: number };

/** Where the one fix goes on the page, next to the candidate's own words. */
export type Mark =
  /** A good line in the wrong place. The slot opens above the first sentence. */
  | { kind: 'move'; sentence: number; slot: string }
  /** Something never said. The slot opens after the sentence. */
  | { kind: 'missing'; sentence: number; slot: string }
  /** A line that hides who did it. The slot opens under it. */
  | { kind: 'unclear'; sentence: number; slot: string };

export type Story = {
  topic: string;
  question: Spoken;
  /** Sentence by sentence, in the candidate's words. The follow-up answer comes last. */
  answer: string[];
  /** How many sentences belong to the first answer. */
  firstAnswer: number;
  followUp: Spoken[];
  note: Spoken;
  mark: Mark;
  retryLabel: string;
  retryPrompt: string;
  retry: string;
  cleared: Spoken;
  title: string;
};

const say = (text: string): Spoken => ({ text });
const voiced = (key: keyof typeof timing, audio: number): Spoken => ({
  text: timing[key].text,
  line: timing[key],
  audio,
});

export const hello = voiced('welcome', require('../../assets/audio/nia/welcome.mp3'));

const clearedLine = estimateTiming([
  { text: 'You opened with the result.', from: 0, to: 1.15 },
  { text: 'Now I know why the story matters.', from: 1.45, to: 3.05 },
]);

export const stories: Story[] = [
  {
    topic: 'Leading a change',
    question: voiced('question', require('../../assets/audio/nia/question.mp3')),
    answer: [
      'We moved the support team onto a new ticketing tool, and nobody wanted it.',
      'We had to help people get comfortable first.',
      'By the second week, they were teaching it to each other.',
      'I sat with each person for their first five tickets.',
    ],
    firstAnswer: 3,
    followUp: [
      voiced('reaction', require('../../assets/audio/nia/reaction.mp3')),
      voiced('follow-up', require('../../assets/audio/nia/follow-up.mp3')),
    ],
    note: voiced('coaching', require('../../assets/audio/nia/coaching.mp3')),
    mark: { kind: 'move', sentence: 2, slot: 'Open here' },
    retryLabel: 'Try a new opening',
    retryPrompt: 'Just the opening. Start with how it turned out.',
    retry: 'My support team ended up teaching a new tool to each other. Two weeks earlier, nobody wanted it.',
    cleared: {
      text: clearedLine.text,
      line: clearedLine,
      audio: require('../../assets/audio/nia/retry-fixed.mp3'),
    },
    title: 'The tool nobody wanted',
  },
  {
    topic: 'A disagreement',
    question: say('Tell me about a time you disagreed with a colleague.'),
    answer: [
      'My manager wanted a shorter signup form, and I thought we’d lose details we needed.',
      'I asked to watch five people try both versions.',
      'They all got stuck on the same two questions, so I moved those to the end.',
    ],
    firstAnswer: 2,
    followUp: [say('You watched five people try it. What did you see?')],
    note: say('You said, “I moved those to the end.” Then the story stopped. I still don’t know if it worked. What happened next?'),
    mark: { kind: 'missing', sentence: 2, slot: 'And then what?' },
    retryLabel: 'Add the ending',
    retryPrompt: 'Just the ending. What happened after you moved them?',
    retry: 'The next five people all finished it, and my manager kept both questions.',
    cleared: say('Now it has an ending. All five people finished.'),
    title: 'The two questions we kept',
  },
  {
    topic: 'Solving a problem',
    question: say('Tell me about a problem you took the lead on solving.'),
    answer: [
      'Support kept getting calls about password resets, about thirty a week.',
      'We read the tickets and we moved the reset link.',
      'Calls dropped to eight a week.',
    ],
    firstAnswer: 2,
    followUp: [say('Thirty calls a week. What changed after you moved the link?')],
    note: say('You said, “we moved the reset link.” Which part of that was you?'),
    mark: { kind: 'unclear', sentence: 1, slot: 'What did you do?' },
    retryLabel: 'Say your part',
    retryPrompt: 'Just that line. What did you do yourself?',
    retry: 'I read a week of tickets, tested three spots for the link and picked the one by the password field.',
    cleared: say('You tested three spots and picked one. Now I know your part.'),
    title: 'Thirty calls down to eight',
  },
];

/** Sentences as they read after a retry. */
export function finalStory(story: Story, retried: boolean): string[] {
  if (!retried) return story.answer;
  const { mark, answer, retry } = story;
  if (mark.kind === 'move') return [retry, ...answer.filter((_, i) => i !== mark.sentence)];
  if (mark.kind === 'unclear') return answer.map((s, i) => (i === mark.sentence ? retry : s));
  return [...answer.slice(0, mark.sentence + 1), retry, ...answer.slice(mark.sentence + 1)];
}
