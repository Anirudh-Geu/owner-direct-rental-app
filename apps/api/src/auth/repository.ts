import type { ConsentType, Locale, SelfSelectableRole, UserRole } from '@rental/contracts';
import type { UserStatus } from '../types.js';

export interface StoredUser {
  id: string;
  providerUid: string;
  phoneHash?: string;
  phoneMasked?: string;
  phoneVerifiedAt?: Date;
  roles: UserRole[];
  activeRole: SelfSelectableRole;
  displayName?: string;
  language: Locale;
  age18DeclaredAt?: Date;
  status: UserStatus;
  memberSince: Date;
  seekerProfile?: { preferredCities?: string[] };
  ownerProfile?: { businessName?: string; managerName?: string };
  preferences: { marketingConsent: boolean; analyticsOptIn: boolean };
  consentVersions: { terms?: string; privacy?: string; marketing?: string; age?: string };
  deletedAt?: Date;
}

export interface ConsentRecord {
  id: string;
  userId: string;
  consentType: ConsentType;
  version: string;
  granted: boolean;
  grantedAt: Date;
  language: Locale;
  source: 'mobile_onboarding' | 'mobile_settings' | 'api';
}

export interface DataRequest {
  id: string;
  userId: string;
  type: 'deletion' | 'export';
  status: 'submitted' | 'requester_authentication_required' | 'authenticated' | 'processing' | 'fulfilled' | 'rejected_with_reason' | 'closed';
  reason?: string;
  idempotencyKey: string;
  dueAt: Date;
  createdAt: Date;
}

export interface OtpAttemptResult {
  allowed: boolean;
  requestId: string;
  resendAvailableAt: Date;
  lockedUntil?: Date;
  reason?: 'phone' | 'device' | 'ip' | 'cooldown';
}

export interface OtpAttemptInput {
  phoneHash: string;
  deviceHash: string;
  ipHash: string;
  now: Date;
  windowMs: number;
  cooldownMs: number;
  phoneMax: number;
  deviceMax: number;
  ipMax: number;
  lockoutMs: number;
}

export interface AuthRepository {
  findUserByProviderUid(providerUid: string): Promise<StoredUser | null>;
  findUserById(userId: string): Promise<StoredUser | null>;
  createUser(input: Omit<StoredUser, 'id'>): Promise<StoredUser>;
  updateUser(userId: string, patch: Partial<Omit<StoredUser, 'id' | 'providerUid' | 'memberSince'>>): Promise<StoredUser>;
  createConsentRecord(input: Omit<ConsentRecord, 'id'>): Promise<ConsentRecord>;
  listConsentRecords(userId: string): Promise<ConsentRecord[]>;
  findDataRequestByIdempotencyKey(userId: string, type: DataRequest['type'], idempotencyKey: string): Promise<DataRequest | null>;
  createDataRequest(input: Omit<DataRequest, 'id' | 'createdAt'>): Promise<DataRequest>;
  recordOtpAttempt(input: OtpAttemptInput): Promise<OtpAttemptResult>;
}
