import type { Environment } from '@rental/config';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FirebaseAuthenticationProvider } from './firebase.js';

export const normalizeFirebasePrivateKey = (privateKey: string) => privateKey.replace(/\\n/g, '\n');

export const createFirebaseAuthenticationProvider = (env: Environment) => {
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    throw new Error('Firebase Admin credentials are required when AUTH_PROVIDER=firebase');
  }
  const app =
    getApps()[0] ??
    initializeApp({
      credential: cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: normalizeFirebasePrivateKey(env.FIREBASE_PRIVATE_KEY),
      }),
    });
  return new FirebaseAuthenticationProvider(getAuth(app));
};
