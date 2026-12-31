import { initializeApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import {
  initializeAuth,
  connectAuthEmulator,
  browserLocalPersistence
} from 'firebase/auth';

// The container writes window.__ENV__ at start (/config.js); `npm start` uses .env.
const env = (name) => window.__ENV__?.[name] || process.env[name] || '';

const firebaseConfig = {
  apiKey: env('REACT_APP_FIREBASE_API_KEY'),
  authDomain: env('REACT_APP_FIREBASE_AUTH_DOMAIN'),
  projectId: env('REACT_APP_FIREBASE_PROJECT_ID'),
  storageBucket: env('REACT_APP_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: env('REACT_APP_FIREBASE_MESSAGING_SENDER_ID'),
  appId: env('REACT_APP_FIREBASE_APP_ID')
};

const missing = ['apiKey', 'authDomain', 'projectId', 'appId'].filter((key) => !firebaseConfig[key]);
if (missing.length > 0) {
  throw new Error(`Missing Firebase configuration: ${missing.join(', ')}. Check your .env file.`);
}

// Firebase keeps one signed-in user per app. Two apps stop a candidate's anonymous
// sign-in from logging out an admin who uses the same browser.
const connect = (name) => {
  const app = initializeApp(firebaseConfig, name);
  const auth = initializeAuth(app, { persistence: browserLocalPersistence });
  const db = getFirestore(app);
  const emulatorHost = env('REACT_APP_EMULATOR_HOST');
  if (emulatorHost) {
    connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, emulatorHost, 8080);
  }
  return { auth, db };
};

export const { auth, db } = connect('admin');
export const { auth: studentAuth, db: studentDb } = connect('student');
