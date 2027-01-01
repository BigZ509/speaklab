import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { auth } from '@/firebase/config';
import { emptyNotebook, notebookKey, parseNotebook, type Notebook } from './notebook';
import { sweepRecordings } from './recordings';

type State = {
  /** Undefined until Firebase has checked for a saved sign-in. */
  user: User | null | undefined;
  book: Notebook;
  /** `unreadable` means saved data exists but cannot be understood. It is never overwritten. */
  status: 'loading' | 'ready' | 'unreadable';
  /** The last change is on screen but could not be written to the phone. */
  unsaved: boolean;
  update: (change: (book: Notebook) => Notebook) => void;
};

const Context = createContext<State | null>(null);

export function useNotebook(): State {
  const state = useContext(Context);
  if (!state) throw new Error('useNotebook needs a NotebookProvider');
  return state;
}

type Loaded = { userId: string | null; book: Notebook; status: State['status'] };
const signedOut: Loaded = { userId: null, book: emptyNotebook, status: 'ready' };

export function NotebookProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [loaded, setLoaded] = useState<Loaded>({ ...signedOut, status: 'loading' });
  const [unsaved, setUnsaved] = useState(false);
  const current = useRef(loaded);
  const writes = useRef(Promise.resolve());

  const show = useCallback((next: Loaded) => {
    current.current = next;
    setLoaded(next);
  }, []);

  useEffect(
    () =>
      onAuthStateChanged(auth, (next) => {
        setUser(next);
        if (!next) return show(signedOut);
        show({ userId: next.uid, book: emptyNotebook, status: 'loading' });
        AsyncStorage.getItem(notebookKey(next.uid))
          .then(parseNotebook)
          .catch(() => null)
          .then((book) => {
            if (current.current.userId !== next.uid) return;
            show({ userId: next.uid, book: book ?? emptyNotebook, status: book ? 'ready' : 'unreadable' });
            if (book && Platform.OS !== 'web') sweepRecordings(next.uid, book.stories.flatMap((s) => s.recordings));
          });
      }),
    [show],
  );

  const update = useCallback(
    (change: (book: Notebook) => Notebook) => {
      const { userId, status, book } = current.current;
      if (!userId || status !== 'ready') return;
      const next = change(book);
      if (next === book) return;
      show({ userId, status, book: next });
      // One write at a time, so an older copy can never land on top of a newer one.
      writes.current = writes.current
        .then(() => AsyncStorage.setItem(notebookKey(userId), JSON.stringify(next)))
        .then(() => setUnsaved(false), () => setUnsaved(true));
    },
    [show],
  );

  return <Context.Provider value={{ user, book: loaded.book, status: loaded.status, unsaved, update }}>{children}</Context.Provider>;
}
