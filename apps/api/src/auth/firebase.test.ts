import { describe, expect, it } from 'vitest';
import { FirebaseAuthenticationProvider, type FirebaseTokenVerifier } from './firebase.js';
import { InvalidTokenError } from './provider.js';
import { normalizeFirebasePrivateKey } from './firebaseAdmin.js';

describe('FirebaseAuthenticationProvider', () => {
  it('accepts revoked-checked phone authentication tokens', async () => {
    let checkRevoked = false;
    const verifier: FirebaseTokenVerifier = {
      async verifyIdToken(_token, requestedCheckRevoked) {
        checkRevoked = Boolean(requestedCheckRevoked);
        return {
          uid: 'firebase-user',
          phone_number: '+15555550100',
          firebase: { sign_in_provider: 'phone' },
        };
      },
    };
    const identity = await new FirebaseAuthenticationProvider(verifier).verifyToken('token');
    expect(checkRevoked).toBe(true);
    expect(identity).toMatchObject({
      providerUid: 'firebase-user',
      phoneNumberE164: '+15555550100',
      phoneVerified: true,
    });
  });

  it('rejects Firebase tokens that did not come from phone authentication', async () => {
    const verifier: FirebaseTokenVerifier = {
      async verifyIdToken() {
        return { uid: 'firebase-user', firebase: { sign_in_provider: 'password' } };
      },
    };
    await expect(
      new FirebaseAuthenticationProvider(verifier).verifyToken('token'),
    ).rejects.toMatchObject({
      diagnostics: { category: 'not_phone_auth', provider: 'firebase' },
    });
  });

  it('categorizes rejected Firebase Admin credentials without exposing token contents', async () => {
    const verifier: FirebaseTokenVerifier = {
      async verifyIdToken() {
        const error = new Error('redacted provider message') as Error & {
          code: string;
          status: number;
        };
        error.code = 'auth/invalid-credential';
        error.status = 400;
        throw error;
      },
    };

    await expect(
      new FirebaseAuthenticationProvider(verifier).verifyToken('token'),
    ).rejects.toMatchObject({
      diagnostics: {
        category: 'credential_rejected',
        firebaseCode: 'auth/invalid-credential',
        httpStatus: 400,
        provider: 'firebase',
      },
    });
  });

  it('categorizes expired, revoked, malformed, and project-mismatched Firebase tokens', async () => {
    const verify = async (code: string) => {
      const verifier: FirebaseTokenVerifier = {
        async verifyIdToken() {
          const error = new Error('redacted provider message') as Error & { code: string };
          error.code = code;
          throw error;
        },
      };
      try {
        await new FirebaseAuthenticationProvider(verifier).verifyToken('token');
        throw new Error('expected token verification to fail');
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidTokenError);
        return (error as InvalidTokenError).diagnostics.category;
      }
    };

    await expect(verify('auth/id-token-expired')).resolves.toBe('expired_token');
    await expect(verify('auth/id-token-revoked')).resolves.toBe('revoked_token');
    await expect(verify('auth/argument-error')).resolves.toBe('malformed_token');
    await expect(verify('auth/invalid-project-id')).resolves.toBe('project_mismatch');
  });

  it('normalizes Firebase private keys idempotently', () => {
    const withLiteralNewlines = 'line-one\\nline-two\\nline-three\\n';
    const withActualNewlines = 'line-one\nline-two\nline-three\n';

    expect(normalizeFirebasePrivateKey(withLiteralNewlines)).toBe(withActualNewlines);
    expect(normalizeFirebasePrivateKey(withActualNewlines)).toBe(withActualNewlines);
  });
});
