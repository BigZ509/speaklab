import type { App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type {
  Session,
  SessionStore,
  TokenVerifier
} from './app.js';

export function createFirebaseDependencies(firebaseApp: App) {
  const db = getFirestore(firebaseApp);
  const collection = db.collection('sessions');

  const store: SessionStore = {
    async create(data) {
      const ref = collection.doc();
      const session = { id: ref.id, ...data };

      await ref.set(session);
      return session;
    },

    async find(id) {
      const doc = await collection.doc(id).get();

      return doc.exists
        ? (doc.data() as Session)
        : null;
    },

    async listByUser(userId, limit) {
      const snapshot = await collection
        .where('userId', '==', userId)
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get();

      return snapshot.docs.map(
        (doc) => doc.data() as Session
      );
    }
  };

  const verifier: TokenVerifier = {
    async verify(token) {
      const decoded = await getAuth(firebaseApp)
        .verifyIdToken(token);

      return decoded.uid;
    }
  };

  return { store, verifier };
}