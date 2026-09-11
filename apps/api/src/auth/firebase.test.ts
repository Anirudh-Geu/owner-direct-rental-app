import { describe, expect, it } from 'vitest';
import { FirebaseAuthenticationProvider, type FirebaseTokenVerifier } from './firebase.js';
import { InvalidTokenError } from './provider.js';

describe('FirebaseAuthenticationProvider', () => {
  it('accepts revoked-checked phone authentication tokens', async () => {
    let checkRevoked = false;
    const verifier: FirebaseTokenVerifier = {
      async verifyIdToken(_token, requestedCheckRevoked) {
        checkRevoked = Boolean(requestedCheckRevoked);
        return { uid: 'firebase-user', phone_number: '+15555550100', firebase: { sign_in_provider: 'phone' } };
      }
    };
    const identity = await new FirebaseAuthenticationProvider(verifier).verifyToken('token');
    expect(checkRevoked).toBe(true);
    expect(identity).toMatchObject({ providerUid: 'firebase-user', phoneNumberE164: '+15555550100', phoneVerified: true });
  });

  it('rejects Firebase tokens that did not come from phone authentication', async () => {
    const verifier: FirebaseTokenVerifier = {
      async verifyIdToken() {
        return { uid: 'firebase-user', firebase: { sign_in_provider: 'password' } };
      }
    };
    await expect(new FirebaseAuthenticationProvider(verifier).verifyToken('token')).rejects.toBeInstanceOf(InvalidTokenError);
  });
});
