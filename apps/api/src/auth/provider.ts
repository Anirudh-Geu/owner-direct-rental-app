export interface ProviderIdentity {
  provider: 'firebase' | 'development';
  providerUid: string;
  phoneNumberE164?: string;
  phoneVerified: boolean;
  mfaVerified: boolean;
}

export interface AuthenticationProvider {
  readonly name: string;
  verifyToken(token: string): Promise<ProviderIdentity>;
}

export class InvalidTokenError extends Error {}
