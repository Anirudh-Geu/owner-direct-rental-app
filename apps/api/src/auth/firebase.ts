import type { AuthenticationProvider } from './provider.js';
import { InvalidTokenError } from './provider.js';

export interface FirebaseTokenVerifier {
  verifyIdToken(token: string, checkRevoked?: boolean): Promise<{ uid: string; phone_number?: string; firebase?: { sign_in_provider?: string } }>;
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
      if (!phoneVerified) throw new InvalidTokenError('Firebase token must come from phone authentication');
      const identity = {
        provider: 'firebase' as const,
        providerUid: decoded.uid,
        phoneVerified,
        mfaVerified: false
      };
      return decoded.phone_number ? { ...identity, phoneNumberE164: decoded.phone_number } : identity;
    } catch {
      throw new InvalidTokenError('Invalid identity token');
    }
  }
}
