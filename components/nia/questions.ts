import { line, type LineKey, type Spoken } from './lines';

export type Question = {
  /** Saved with each story. The first three ids match the ones older sessions already use. */
  id: string;
  topic: string;
  spoken: Spoken;
};

const question = (id: string, topic: string, key: LineKey): Question => ({
  id,
  topic,
  spoken: line(key),
});

export const questions: readonly Question[] = [
  question('lead-change', 'Leading a change', 'question'),
  question('conflict-resolution', 'A disagreement', 'q-conflict-resolution'),
  question('solve-problem', 'Solving a problem', 'q-solve-problem'),
  question('ownership-mistake', 'A mistake', 'q-ownership-mistake'),
  question('help-teammate', 'Helping a teammate', 'q-help-teammate'),
  question('tight-deadline', 'A tight deadline', 'q-tight-deadline'),
  question('complex-idea', 'Explaining something hard', 'q-complex-idea'),
  question('hard-feedback', 'Hard feedback', 'q-hard-feedback'),
  question('proud-work', 'Work you’re proud of', 'q-proud-work'),
];
export const findQuestion = (id: string) => questions.find((q) => q.id === id) ?? questions[0];

/** The next question to ask: never one from this session, and ones without a story first. */
export function suggest(told: readonly string[], skip: readonly string[] = [], count = 1): Question[] {
  const open = questions.filter((q) => !skip.includes(q.id));
  return [...open.filter((q) => !told.includes(q.id)), ...open.filter((q) => told.includes(q.id))].slice(0, count);
}
