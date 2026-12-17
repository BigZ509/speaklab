import {
  applicationDefault,
  getApps,
  getApp,
  initializeApp
} from 'firebase-admin/app';

import { createApp } from './app.js';
import { createFirebaseDependencies } from './firebase.js';

const firebaseApp = getApps().length
  ? getApp()
  : initializeApp({
      credential: applicationDefault()
    });

const { store, verifier } =
  createFirebaseDependencies(firebaseApp);

const port = Number(process.env.PORT ?? 3000);

createApp(store, verifier).listen(port, () => {
  console.log(`SpeakLab API listening on :${port}`);
});