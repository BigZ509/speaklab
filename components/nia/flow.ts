import { blankStory, type Story } from './story';

export type Beat = 'home' | 'job' | 'pick' | 'ask' | 'listen' | 'think' | 'coach' | 'cleared' | 'end';
export type Turn = 'first' | 'follow' | 'retry';
export type Trouble =
  /** No permission to record. */
  | 'mic'
  /** The mic is on but nobody has spoken for a while. */
  | 'quiet'
  /** The answer is saved on the phone but could not be sent. */
  | 'unsent'
  /** Sent, but there were no words in it. */
  | 'unheard';

export type Session = {
  beat: Beat;
  turn: Turn;
  trouble: Trouble | null;
  job: string;
  length: 1 | 2;
  story: Story | null;
  /** Whether the last retry did what Nia asked. */
  fixed: boolean;
  tries: number;
  /** The candidate said Nia's note was wrong, so she drops it. */
  dropped: boolean;
  kept: { story: Story; retried: boolean; dropped: boolean }[];
};

export type Action =
  | { type: 'start' | 'named' | 'back' | 'answer' | 'done' | 'retry' | 'drop' | 'leave' | 'again' }
  | { type: 'job'; value: string }
  | { type: 'length'; value: 1 | 2 }
  | { type: 'pick'; question: string; id: string }
  | { type: 'trouble'; value: Trouble | null }
  | { type: 'heard'; story?: Partial<Story>; fixed?: boolean }
  /** `question` is only used when the interview has another one to ask. */
  | { type: 'next'; question: string; id: string };

export const MAX_TRIES = 2;
export const initial: Session = {
  beat: 'home',
  turn: 'first',
  trouble: null,
  job: '',
  length: 2,
  story: null,
  fixed: false,
  tries: 0,
  dropped: false,
  kept: [],
};
const fresh = { turn: 'first', trouble: null, fixed: false, tries: 0, dropped: false } as const;

export function reduce(s: Session, a: Action): Session {
  const home: Session = { ...initial, job: s.job, length: s.length };
  switch (a.type) {
    case 'start':
      return s.beat === 'home' ? { ...home, beat: s.job ? 'pick' : 'job' } : s;
    case 'again':
      return s.beat === 'end' ? { ...home, beat: 'pick' } : s;
    case 'leave':
      return home;
    case 'back':
      return s.beat === 'pick' ? { ...home, beat: 'job' } : home;
    case 'job':
      return { ...s, job: a.value };
    case 'named':
      return s.job.trim() ? { ...s, job: s.job.trim(), beat: 'pick' } : s;
    case 'length':
      return { ...s, length: a.value };
    case 'pick':
      return { ...home, ...fresh, story: blankStory(a.id, a.question), beat: 'ask' };
    case 'answer':
      return s.beat === 'ask' || (s.beat === 'listen' && s.trouble === 'mic') || (s.beat === 'think' && s.trouble === 'unheard')
        ? { ...s, beat: 'listen', trouble: null }
        : s;
    case 'trouble':
      return s.trouble === a.value ? s : { ...s, trouble: a.value };
    case 'done':
      return s.beat === 'listen' && s.trouble !== 'mic' ? { ...s, beat: 'think', trouble: null } : s;
    case 'heard': {
      if (s.beat !== 'think' || s.trouble || !s.story) return s;
      const story = { ...s.story, ...a.story };
      if (s.turn === 'first') return { ...s, story, beat: 'ask', turn: 'follow' };
      if (s.turn === 'follow') return { ...s, story, beat: 'coach' };
      return { ...s, story, beat: 'cleared', fixed: a.fixed ?? true, tries: s.tries + 1 };
    }
    case 'retry':
      return (s.beat === 'coach' && s.story?.about && !s.dropped) || (s.beat === 'cleared' && !s.fixed && s.tries < MAX_TRIES)
        ? { ...s, beat: 'listen', turn: 'retry' }
        : s;
    case 'drop':
      return s.beat === 'coach' ? { ...s, dropped: true } : s;
    case 'next': {
      if ((s.beat !== 'coach' && s.beat !== 'cleared') || !s.story) return s;
      const story = s.dropped ? { ...s.story, about: null } : s.story;
      const kept = [...s.kept, { story, retried: s.beat === 'cleared' && s.fixed, dropped: s.dropped }];
      if (kept.length < s.length) return { ...s, ...fresh, kept, story: blankStory(a.id, a.question), beat: 'ask' };
      return { ...s, kept, trouble: null, beat: 'end' };
    }
  }
}
