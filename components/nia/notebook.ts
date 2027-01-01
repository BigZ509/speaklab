import type { CoachingMemory } from '@/speechEngine/coaching/coach';
import { finalStory, type Story } from './story';

/** Everything SpeakLab keeps for one person, on their phone, until the backend can hold it (#19). */
export type SavedStory = {
  id: string;
  questionId: string;
  title: string;
  text: string;
  savedAt: string;
  /** File names, not full paths: iOS moves the app's folder when it updates. */
  recordings: string[];
};

export type Notebook = {
  version: 1;
  job: string;
  weeklyGoal: number;
  practices: string[];
  stories: SavedStory[];
  /** Which notes Nia has given, by pattern name. Never what the person said. */
  memory: CoachingMemory;
};

export const emptyNotebook: Notebook = {
  version: 1,
  job: '',
  weeklyGoal: 3,
  practices: [],
  stories: [],
  memory: { entries: [] },
};

export const notebookKey = (userId: string) => `speaklab:nia:v1:${userId}`;

const isList = (value: unknown, check: (item: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null && check(item));

/** Returns null for anything it does not fully understand, so it is never written over. */
export function parseNotebook(raw: string | null): Notebook | null {
  if (raw === null) return emptyNotebook;
  let data: Partial<Notebook>;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const ok =
    typeof data === 'object' && data !== null && data.version === 1 &&
    typeof data.job === 'string' &&
    typeof data.weeklyGoal === 'number' &&
    Array.isArray(data.practices) && data.practices.every((p) => typeof p === 'string') &&
    isList(data.stories, (s) => typeof s.id === 'string' && typeof s.questionId === 'string' && typeof s.title === 'string' && typeof s.text === 'string' && typeof s.savedAt === 'string' && Array.isArray(s.recordings)) &&
    isList(data.memory?.entries, (e) => typeof e.attemptId === 'string');
  return ok ? (data as Notebook) : null;
}

const fileName = (uri: string) => uri.split('/').pop() ?? uri;

export type Kept = { story: Story; retried: boolean; dropped: boolean };

/** Adds a finished interview. Running it twice with the same stories changes nothing. */
export function addInterview(book: Notebook, kept: readonly Kept[], memory: CoachingMemory, at: string): Notebook {
  const fresh = kept.filter(({ story }) => !book.stories.some((s) => s.id === story.id));
  if (!fresh.length) return book;
  return {
    ...book,
    practices: [...book.practices, at],
    // A note the person rejected is not something to remember about them.
    memory: { entries: memory.entries.filter((e) => !fresh.some((k) => k.dropped && k.story.id === e.attemptId)) },
    stories: [
      ...fresh.map(({ story, retried }) => ({
        id: story.id,
        questionId: story.questionId,
        title: story.title,
        text: finalStory(story, retried).join(' '),
        savedAt: at,
        recordings: recordingsOf(story, retried),
      })),
      ...book.stories,
    ],
  };
}

/** The recordings that match the saved words, in the order to play them. */
function recordingsOf({ moments, retryMoment, retell, mark }: Story, retried: boolean): string[] {
  const answers = [...new Set(moments.map((m) => m.uri))];
  const uris =
    !retried || !retryMoment ? answers
    : retell ? [retryMoment.uri]
    : mark?.kind === 'move' ? [retryMoment.uri, ...answers]
    : [...answers, retryMoment.uri];
  // A browser recording disappears with its tab.
  return uris.filter((uri) => !uri.startsWith('blob:')).map(fileName);
}

/** Weeks start on Monday. */
export function practicesThisWeek(book: Notebook, today: Date): number {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  return book.practices.filter((p) => new Date(p) >= monday && new Date(p) <= today).length;
}
