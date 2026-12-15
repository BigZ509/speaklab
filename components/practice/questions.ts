export type InterviewQuestion = {
  id: string;
  text: string;
};

export const DEFAULT_QUESTION_ID = 'complex-idea';

/**
 * Question catalog. History groups and "Repeat this question" use these ids.
 * Only the default question is reachable from Home today; the others are a seam
 * for a future question picker and keep their ids stable for saved sessions.
 */
export const INTERVIEW_QUESTIONS: readonly InterviewQuestion[] = [
  {
    id: DEFAULT_QUESTION_ID,
    text: 'Tell me about a time you had to explain a complex idea clearly.',
  },
  {
    id: 'conflict-resolution',
    text: 'Describe a disagreement on a team and how you worked toward a resolution.',
  },
  {
    id: 'ownership-mistake',
    text: 'Tell me about a mistake you made and what you changed afterward.',
  },
];

export function getQuestionById(id?: string | null): InterviewQuestion {
  return INTERVIEW_QUESTIONS.find(q => q.id === id) ?? INTERVIEW_QUESTIONS[0];
}
