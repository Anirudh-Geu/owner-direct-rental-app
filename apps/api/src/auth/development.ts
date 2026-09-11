import { UserRoleSchema } from '@rental/contracts';
import type { AuthenticationProvider } from './provider.js';
import { InvalidTokenError } from './provider.js';

export class DevelopmentAuthenticationProvider implements AuthenticationProvider {
  readonly name = 'development';

  constructor(environment: string, enabled: boolean) {
    if (environment === 'production' || !enabled) {
      throw new Error('Development authentication may only run when explicitly enabled outside production');
    }
  }

  async verifyToken(token: string) {
    const [prefix, id, role, phoneNumber] = token.split(':');
    const parsed = UserRoleSchema.safeParse(role);
    if (prefix !== 'dev' || !id || !parsed.success) {
      throw new InvalidTokenError('Invalid development token');
    }
    const identity = {
      provider: 'development' as const,
      providerUid: id,
      phoneVerified: true,
      mfaVerified: parsed.data === 'moderator' || parsed.data === 'administrator'
    };
    if (phoneNumber?.startsWith('+')) return { ...identity, phoneNumberE164: phoneNumber };
    return {
      ...identity
    };
  }
}
