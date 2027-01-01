import { stories } from './stories';

export type Beat = 'home' | 'job' | 'pick' | 'ask' | 'listen' | 'think' | 'coach' | 'cleared' | 'end';
export type Turn = 'first' | 'follow' | 'retry';
/** Trouble that can happen while it is the candidate's turn or their answer is being sent. */
export type Trouble = 'mic' | 'quiet' | 'offline';

export type Session = {
  beat: Beat;
  turn: Turn;
  trouble: Trouble | null;
  job: string;
  length: 1 | 2;
  first: number;
  asked: number;
  /** Stories from this session, in order, with whether the one fix was retried. */
  kept: { story: number; retried: boolean }[];
  /** The candidate said Nia's note was wrong, so she drops it. */
  dropped: boolean;
  practices: number;
};

export type Action =
  | { type: 'start' | 'back' | 'named' | 'answer' | 'done' | 'heard' | 'retry' | 'drop' | 'next' | 'leave' | 'again' }
  | { type: 'job'; value: string }
  | { type: 'length'; value: 1 | 2 }
  | { type: 'pick'; story: number }
  | { type: 'trouble'; value: Trouble | null }
  /** Preview only: open a problem screen from Home. */
  | { type: 'show'; value: Trouble };

export const WEEKLY_GOAL = 3;
export const initial: Session = {
  beat: 'home',
  turn: 'first',
  trouble: null,
  job: '',
  length: 2,
  first: 0,
  asked: 0,
  kept: [],
  dropped: false,
  practices: 2,
};

export const currentStory = (s: Session) => (s.first + s.asked) % stories.length;

export function reduce(s: Session, a: Action): Session {
  const home = { ...initial, job: s.job, length: s.length, practices: s.practices };
  switch (a.type) {
    case 'start':
      return s.beat === 'home' ? { ...s, beat: s.job ? 'pick' : 'job' } : s;
    case 'again':
      return s.beat === 'end' ? { ...home, beat: 'pick' } : s;
    case 'leave':
      return home;
    case 'back':
      return s.beat === 'pick' ? { ...s, beat: 'job' } : home;
    case 'job':
      return { ...s, job: a.value };
    case 'named':
      return s.job.trim() ? { ...s, job: s.job.trim(), beat: 'pick' } : s;
    case 'length':
      return { ...s, length: a.value };
    case 'pick':
      return s.beat === 'pick' ? { ...s, first: a.story, asked: 0, beat: 'ask', turn: 'first' } : s;
    case 'answer':
      return s.beat === 'ask' || (s.beat === 'listen' && s.trouble)
        ? { ...s, beat: 'listen', trouble: null }
        : s;
    case 'trouble':
      return { ...s, trouble: a.value };
    case 'show':
      return { ...home, beat: a.value === 'offline' ? 'think' : 'listen', trouble: a.value };
    case 'done':
      return s.beat === 'listen' && s.trouble !== 'mic' ? { ...s, beat: 'think', trouble: null } : s;
    case 'heard':
      if (s.beat !== 'think' || s.trouble) return s;
      if (s.turn === 'first') return { ...s, beat: 'ask', turn: 'follow' };
      return { ...s, beat: s.turn === 'retry' ? 'cleared' : 'coach' };
    case 'retry':
      return s.beat === 'coach' ? { ...s, beat: 'listen', turn: 'retry' } : s;
    case 'drop':
      return s.beat === 'coach' ? { ...s, dropped: true } : s;
    case 'next': {
      if (s.beat !== 'coach' && s.beat !== 'cleared') return s;
      const kept = [...s.kept, { story: currentStory(s), retried: s.beat === 'cleared' }];
      if (kept.length < s.length)
        return { ...s, kept, asked: s.asked + 1, beat: 'ask', turn: 'first', dropped: false };
      return { ...s, kept, beat: 'end', practices: s.practices + 1 };
    }
  }
}
