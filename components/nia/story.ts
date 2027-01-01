import { line, type Spoken } from './lines';
import { findQuestion } from './questions';

/** Where the one fix goes on the page, next to the candidate's own words. */
export type Mark =
  /** A good line in the wrong place. The space opens above the first sentence. */
  | { kind: 'move'; sentence: number; slot: string }
  /** Something never said. The space opens after the sentence. */
  | { kind: 'missing'; sentence: number; slot: string }
  /** A line to say again. The space opens under it. */
  | { kind: 'again'; sentence: number; slot: string }
  /** A line that worked. Nothing to fix. */
  | { kind: 'keep'; sentence: number };

/** A stretch of one of the candidate's recordings. */
export type Moment = { uri: string; from: number; to: number };

export type Story = {
  /** Also the attempt id Nia's memory uses, so a note is never given twice for one answer. */
  id: string;
  questionId: string;
  topic: string;
  question: Spoken;
  followUp: Spoken[];
  /** Sentence by sentence, in the candidate's words. The follow-up answer comes last. */
  answer: string[];
  /** How many sentences belong to the first answer. */
  firstAnswer: number;
  /** Where to hear each sentence. Empty when there is no recording. */
  moments: Moment[];
  note: Spoken;
  /** What the note is about, or null when there is nothing to work on. */
  about: string | null;
  mark: Mark | null;
  retryLabel: string;
  retryPrompt: string;
  retry: string;
  retryMoment: Moment | null;
  /** The retry tells the whole story again, so it replaces the first version. */
  retell: boolean;
  cleared: Spoken;
  title: string;
};

export function blankStory(id: string, questionId: string): Story {
  const { topic, spoken } = findQuestion(questionId);
  return {
    id,
    questionId,
    topic,
    question: spoken,
    followUp: [],
    answer: [],
    firstAnswer: 0,
    moments: [],
    note: line('note-nothing'),
    about: null,
    mark: null,
    retryLabel: '',
    retryPrompt: '',
    retry: '',
    retryMoment: null,
    retell: false,
    cleared: line('not-yet'),
    title: topic,
  };
}

/** A written example for design review. It is not anyone's real answer. */
export const sample: Story = {
  ...blankStory('sample', 'lead-change'),
  answer: [
    'We moved the support team onto a new ticketing tool, and nobody wanted it.',
    'We had to help people get comfortable first.',
    'By the second week, they were teaching it to each other.',
    'I sat with each person for their first five tickets.',
  ],
  firstAnswer: 3,
  followUp: [line('reaction'), line('follow-up')],
  note: line('coaching'),
  about: 'result_buried',
  mark: { kind: 'move', sentence: 2, slot: 'Open here' },
  retryLabel: 'Try a new opening',
  retryPrompt: 'Just the opening. Start with how it turned out.',
  retry: 'My support team ended up teaching a new tool to each other. Two weeks earlier, nobody wanted it.',
  cleared: line('fixed-opening'),
  title: 'The tool nobody wanted',
};

/** Sentences as they read after a retry. */
export function finalStory(story: Story, retried: boolean): string[] {
  const { mark, answer, retry, retell } = story;
  if (!retried || !mark || mark.kind === 'keep') return answer;
  if (retell) return [retry];
  if (mark.kind === 'move') return [retry, ...answer.filter((_, i) => i !== mark.sentence)];
  if (mark.kind === 'again') return answer.map((s, i) => (i === mark.sentence ? retry : s));
  return [...answer.slice(0, mark.sentence + 1), retry, ...answer.slice(mark.sentence + 1)];
}
