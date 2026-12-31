
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createFirebaseDependencies } from '../src/firebase.js';

// Prevent accidental testing against production.
if (
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
  process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
  process.env.GCLOUD_PROJECT !== 'demo-speaklab'
) {
  throw new Error('Integration tests require local Firebase emulators');
}

const firebaseApp = initializeApp(
  { projectId: 'demo-speaklab' },
  'session-integration'
);

const { store, verifier } =
  createFirebaseDependencies(firebaseApp);

const app = createApp(store, verifier);

type TestUser = {
  localId: string;
  idToken: string;
};

async function createTestUser(): Promise<TestUser> {
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: `${randomUUID()}@example.com`,
        password: 'SpeakLabTest123',
        returnSecureToken: true
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Test user creation failed: ${response.status}`);
  }

  return await response.json() as TestUser;
}

let alice: TestUser;
let bob: TestUser;

beforeEach(async () => {
  alice = await createTestUser();
  bob = await createTestUser();
});

afterAll(async () => {
  await deleteApp(firebaseApp);
});

describe('Firebase session integration', () => {
  it('creates and retrieves a persisted session', async () => {
    const created = await request(app)
      .post('/sessions')
      .set('Authorization', `Bearer ${alice.idToken}`)
      .send({ questionId: 'q001' });

    expect(created.status).toBe(201);
    expect(created.body.userId).toBe(alice.localId);
    expect(created.body.version).toBe(1);

    const dependencies = createFirebaseDependencies(firebaseApp);

    const reopenedApp = createApp(
      dependencies.store,
      dependencies.verifier
    );

    const retrieved = await request(reopenedApp)
      .get(`/sessions/${created.body.id}`)
      .set('Authorization', `Bearer ${alice.idToken}`);

    expect(retrieved.status).toBe(200);
    expect(retrieved.body).toEqual(created.body);
  });

  it('prevents cross-user session reads', async () => {
    const created = await request(app)
      .post('/sessions')
      .set('Authorization', `Bearer ${alice.idToken}`)
      .send({ questionId: 'q001' });

    expect(created.status).toBe(201);

    const result = await request(app)
      .get(`/sessions/${created.body.id}`)
      .set('Authorization', `Bearer ${bob.idToken}`);

    expect(result.status).toBe(404);
    expect(result.body.error).toBe('SESSION_NOT_FOUND');
  });

  it('rejects attempts to create sessions for another user', async () => {
    const result = await request(app)
      .post('/sessions')
      .set('Authorization', `Bearer ${bob.idToken}`)
      .send({
        questionId: 'q001',
        userId: alice.localId
      });

    expect(result.status).toBe(400);
  });

  it('lists only sessions belonging to the authenticated user', async () => {
    const sessionA = await request(app)
      .post('/sessions')
      .set('Authorization', `Bearer ${alice.idToken}`)
      .send({ questionId: 'q001' });

    const sessionB = await request(app)
      .post('/sessions')
      .set('Authorization', `Bearer ${bob.idToken}`)
      .send({ questionId: 'q002' });

    expect(sessionA.status).toBe(201);
    expect(sessionB.status).toBe(201);

    const listA = await request(app)
      .get('/sessions')
      .set('Authorization', `Bearer ${alice.idToken}`);

    const listB = await request(app)
      .get('/sessions')
      .set('Authorization', `Bearer ${bob.idToken}`);

    expect(listA.status).toBe(200);
    expect(listB.status).toBe(200);

    expect(listA.body.sessions).toEqual([sessionA.body]);
    expect(listB.body.sessions).toEqual([sessionB.body]);
  });

  it('limits session listings to 20 records', async () => {
    for (let i = 0; i < 25; i++) {
      const created = await request(app)
        .post('/sessions')
        .set('Authorization', `Bearer ${alice.idToken}`)
        .send({ questionId: `q${i}` });

      expect(created.status).toBe(201);
    }

    const result = await request(app)
      .get('/sessions')
      .set('Authorization', `Bearer ${alice.idToken}`);

    expect(result.status).toBe(200);
    expect(result.body.sessions).toHaveLength(20);
  });

  it('rejects unauthenticated requests', async () => {
    const result = await request(app)
      .get('/sessions');

    expect(result.status).toBe(401);
  });
});
