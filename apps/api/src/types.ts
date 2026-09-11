import type { Locale, SelfSelectableRole, UserRole } from '@rental/contracts';

export type UserStatus = 'active' | 'warned' | 'suspended' | 'banned' | 'deletion_pending' | 'deleted';

export interface AuthenticatedUser {
  id: string;
  providerUid: string;
  phoneHash?: string;
  phoneMasked?: string;
  roles: UserRole[];
  activeRole: SelfSelectableRole;
  phoneVerified: boolean;
  mfaVerified: boolean;
  language: Locale;
  age18DeclaredAt?: Date;
  status: UserStatus;
}

declare module 'express-serve-static-core' {
  interface Request {
    correlationId: string;
    user?: AuthenticatedUser;
  }
}
