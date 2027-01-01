import { FirebaseError } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '@/firebase/config';

/** The same Firebase sign-in the app already uses. Each call returns a message to show, or null. */
type Outcome = Promise<string | null>;

const messages: Record<string, string> = {
  'auth/invalid-credential': 'That email and password don’t match.',
  'auth/wrong-password': 'That email and password don’t match.',
  'auth/user-not-found': 'That email and password don’t match.',
  'auth/invalid-email': 'Check the email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Use at least 6 characters for your password.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': 'You’re offline. Check your connection and try again.',
};

async function attempt(action: () => Promise<unknown>, fallback: string): Outcome {
  try {
    await action();
    return null;
  } catch (error) {
    return (error instanceof FirebaseError && messages[error.code]) || fallback;
  }
}

export const signIn = (email: string, password: string) =>
  attempt(() => signInWithEmailAndPassword(auth, email.trim(), password), 'Couldn’t sign you in. Try again.');

export const createAccount = (name: string, email: string, password: string) =>
  attempt(async () => {
    const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
    // The account works without this, so a failed profile never blocks someone from practicing.
    setDoc(doc(db, 'user', user.uid), { email: user.email, uid: user.uid, username: name.trim() }, { merge: true }).catch(() => {});
  }, 'Couldn’t create your account. Try again.');

export const resetPassword = (email: string) =>
  attempt(async () => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      // Saying "no such account" would tell a stranger who uses SpeakLab.
      if (!(error instanceof FirebaseError && error.code === 'auth/user-not-found')) throw error;
    }
  }, 'Couldn’t send the email. Try again.');

export const leaveAccount = () => attempt(() => signOut(auth), 'Couldn’t sign you out. Try again.');
