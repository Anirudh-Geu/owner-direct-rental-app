import type { AuthenticationProvider } from './provider.js';
import {
  InvalidTokenError,
  type InvalidTokenCategory,
  type InvalidTokenDiagnostics,
} from './provider.js';

export interface FirebaseTokenVerifier {
  verifyIdToken(
    token: string,
    checkRevoked?: boolean,
  ): Promise<{ uid: string; phone_number?: string; firebase?: { sign_in_provider?: string } }>;
}

/** Adapter boundary; production bootstrap injects Firebase Admin without storing service-account keys in the repo. */
export class FirebaseAuthenticationProvider implements AuthenticationProvider {
  readonly name = 'firebase';

  constructor(private readonly verifier: FirebaseTokenVerifier) {}

  async verifyToken(token: string) {
    try {
      const decoded = await this.verifier.verifyIdToken(token, true);
      const signedInWithPhone = decoded.firebase?.sign_in_provider === 'phone';
      const phoneVerified = Boolean(decoded.phone_number) && signedInWithPhone;
      if (!phoneVerified) {
        throw new InvalidTokenError('Firebase token must come from phone authentication', {
          category: 'not_phone_auth',
          provider: this.name,
        });
      }
      const identity = {
        provider: 'firebase' as const,
        providerUid: decoded.uid,
        phoneVerified,
        mfaVerified: false,
      };
      return decoded.phone_number
        ? { ...identity, phoneNumberE164: decoded.phone_number }
        : identity;
    } catch (error) {
      throw new InvalidTokenError(
        'Invalid identity token',
        firebaseTokenDiagnostics(error, this.name),
      );
    }
  }
}

const firebaseTokenDiagnostics = (error: unknown, provider: string): InvalidTokenDiagnostics => {
  if (error instanceof InvalidTokenError) return error.diagnostics;
  const firebaseCode = readStringProperty(error, 'code');
  const httpStatus = readNumberProperty(error, 'status') ?? readNumberProperty(error, 'statusCode');
  return {
    category: categorizeFirebaseTokenFailure(firebaseCode, httpStatus),
    provider,
    ...(firebaseCode ? { firebaseCode } : {}),
    ...(httpStatus ? { httpStatus } : {}),
  };
};

const categorizeFirebaseTokenFailure = (
  firebaseCode: string | undefined,
  httpStatus: number | undefined,
): InvalidTokenCategory => {
  if (firebaseCode === 'auth/id-token-expired') return 'expired_token';
  if (firebaseCode === 'auth/id-token-revoked') return 'revoked_token';
  if (firebaseCode === 'auth/argument-error') return 'malformed_token';
  if (firebaseCode === 'auth/invalid-credential' || firebaseCode === 'app/invalid-credential') {
    return 'credential_rejected';
  }
  if (firebaseCode === 'auth/project-not-found') return 'project_mismatch';
  if (firebaseCode === 'auth/invalid-project-id') return 'project_mismatch';
  if (!firebaseCode && httpStatus === 400) return 'credential_rejected';
  return 'unknown';
};

const readStringProperty = (value: unknown, property: string) => {
  if (!value || typeof value !== 'object' || !(property in value)) return undefined;
  const propertyValue = (value as Record<string, unknown>)[property];
  return typeof propertyValue === 'string' ? propertyValue : undefined;
};

const readNumberProperty = (value: unknown, property: string) => {
  if (!value || typeof value !== 'object' || !(property in value)) return undefined;
  const propertyValue = (value as Record<string, unknown>)[property];
  return typeof propertyValue === 'number' ? propertyValue : undefined;
};
