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

export type InvalidTokenCategory =
  | 'app_check_token'
  | 'credential_rejected'
  | 'expired_token'
  | 'malformed_authorization_header'
  | 'malformed_token'
  | 'not_phone_auth'
  | 'project_mismatch'
  | 'revoked_token'
  | 'unknown';

export interface InvalidTokenDiagnostics {
  readonly category: InvalidTokenCategory;
  readonly provider?: string;
  readonly firebaseCode?: string;
  readonly httpStatus?: number;
}

export class InvalidTokenError extends Error {
  constructor(
    message = 'Invalid identity token',
    readonly diagnostics: InvalidTokenDiagnostics = { category: 'unknown' },
  ) {
    super(message);
    this.name = 'InvalidTokenError';
  }
}
