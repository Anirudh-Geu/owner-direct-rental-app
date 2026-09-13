import type { Environment } from '@rental/config';
import type { ConsentRecordDto, Locale, SelfSelectableRole, UserDto, UserRole } from '@rental/contracts';
import { selfSelectableRoles } from '@rental/contracts';
import type { ProviderIdentity } from './provider.js';
import type { AuthRepository, ConsentRecord, DataRequest, StoredUser } from './repository.js';
import { hashSensitiveValue, maskPhoneNumber } from './hash.js';
import type { AuthenticatedUser } from '../types.js';
import { AppError } from '../errors.js';
import { permissionsForRoles } from './permissions.js';

export class SessionService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly env: Environment
  ) {}

  async createOrUpdateSession(identity: ProviderIdentity, input: { language?: Locale; activeRole?: SelfSelectableRole }) {
    const existing = await this.repository.findUserByProviderUid(identity.providerUid);
    const now = new Date();
    const phoneHash = identity.phoneNumberE164 ? hashSensitiveValue(identity.phoneNumberE164, this.env.PHONE_HASH_PEPPER) : undefined;
    const phoneMasked = identity.phoneNumberE164 ? maskPhoneNumber(identity.phoneNumberE164) : undefined;
    const activeRole = input.activeRole ?? existing?.activeRole ?? 'seeker';
    const roles = addSelfSelectableRole(existing?.roles ?? ['seeker'], activeRole);

    const patch = {
      ...(phoneHash ? { phoneHash } : {}),
      ...(phoneMasked ? { phoneMasked } : {}),
      ...(identity.phoneVerified ? { phoneVerifiedAt: existing?.phoneVerifiedAt ?? now } : {}),
      roles,
      activeRole,
      ...(input.language ? { language: input.language } : {})
    };

    const user = existing
      ? await this.repository.updateUser(existing.id, patch)
      : await this.repository.createUser({
          providerUid: identity.providerUid,
          ...patch,
          language: input.language ?? 'en',
          status: 'active',
          memberSince: now,
          preferences: { marketingConsent: false, analyticsOptIn: false },
          consentVersions: {}
        });

    return user;
  }

  async getAuthenticatedUser(identity: ProviderIdentity): Promise<AuthenticatedUser> {
    const user = await this.createOrUpdateSession(identity, {});
    if (user.status === 'deleted') {
      throw new AppError(403, 'STATE_CONFLICT', 'This account has been deleted');
    }
    if (user.status === 'suspended' || user.status === 'banned') {
      throw new AppError(403, 'FORBIDDEN', 'This account is restricted');
    }
    return toAuthenticatedUser(user, identity.mfaVerified);
  }

  async getMe(userId: string) {
    const user = await this.getExistingUser(userId);
    const consents = await this.repository.listConsentRecords(userId);
    return {
      user: toUserDto(user),
      profiles: {
        seeker: user.seekerProfile ?? {},
        owner: user.ownerProfile ?? {}
      },
      preferences: user.preferences,
      consents: consents.map(toConsentRecordDto)
    };
  }

  async updateProfile(
    userId: string,
    patch: {
      displayName?: string;
      language?: Locale;
      seekerProfile?: NonNullable<StoredUser['seekerProfile']>;
      ownerProfile?: NonNullable<StoredUser['ownerProfile']>;
    }
  ) {
    const user = await this.repository.updateUser(userId, patch);
    return toUserDto(user);
  }

  async updatePreferences(userId: string, patch: { marketingConsent?: boolean; analyticsOptIn?: boolean; language?: Locale }) {
    const current = await this.getExistingUser(userId);
    const user = await this.repository.updateUser(userId, {
      preferences: { ...current.preferences, ...withoutUndefined({ marketingConsent: patch.marketingConsent, analyticsOptIn: patch.analyticsOptIn }) },
      ...(patch.language ? { language: patch.language } : {})
    });
    return user.preferences;
  }

  async switchRole(userId: string, role: SelfSelectableRole) {
    const current = await this.getExistingUser(userId);
    const user = await this.repository.updateUser(userId, { activeRole: role, roles: addSelfSelectableRole(current.roles, role) });
    return toUserDto(user);
  }

  async recordAgeDeclaration(userId: string, input: { consentVersion: string; language: Locale }) {
    const now = new Date();
    const user = await this.repository.updateUser(userId, {
      age18DeclaredAt: now,
      consentVersions: { ...(await this.getExistingUser(userId)).consentVersions, age: input.consentVersion }
    });
    await this.repository.createConsentRecord({
      userId,
      consentType: 'age',
      version: input.consentVersion,
      granted: true,
      grantedAt: now,
      language: input.language,
      source: 'mobile_onboarding'
    });
    return toUserDto(user);
  }

  async recordConsent(userId: string, input: Omit<ConsentRecord, 'id' | 'userId' | 'grantedAt'>) {
    const now = new Date();
    const current = await this.getExistingUser(userId);
    const consentVersions = { ...current.consentVersions, ...(input.granted ? { [input.consentType]: input.version } : {}) };
    const preferences = input.consentType === 'marketing' ? { ...current.preferences, marketingConsent: input.granted } : current.preferences;
    await this.repository.updateUser(userId, { consentVersions, preferences });
    return toConsentRecordDto(
      await this.repository.createConsentRecord({
        userId,
        ...input,
        grantedAt: now
      })
    );
  }

  async requestAccountDeletion(userId: string, input: { reason?: string; idempotencyKey?: string }): Promise<DataRequest> {
    if (!input.idempotencyKey) throw new AppError(400, 'VALIDATION_FAILED', 'Idempotency-Key is required for account deletion');
    const existing = await this.repository.findDataRequestByIdempotencyKey(userId, 'deletion', input.idempotencyKey);
    if (existing) return existing;
    const now = new Date();
    const dueAt = new Date(now.getTime() + this.env.ACCOUNT_DELETION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await this.repository.updateUser(userId, { status: 'deletion_pending', deletedAt: now });
    return this.repository.createDataRequest({
      userId,
      type: 'deletion',
      status: 'authenticated',
      ...(input.reason ? { reason: input.reason } : {}),
      idempotencyKey: input.idempotencyKey,
      dueAt
    });
  }

  async startOtp(input: { phoneNumber: string; deviceId: string; ipAddress: string }) {
    const now = new Date();
    const phoneHash = hashSensitiveValue(input.phoneNumber, this.env.PHONE_HASH_PEPPER);
    const result = await this.repository.recordOtpAttempt({
      phoneHash,
      deviceHash: hashSensitiveValue(input.deviceId, this.env.PHONE_HASH_PEPPER),
      ipHash: hashSensitiveValue(input.ipAddress, this.env.PHONE_HASH_PEPPER),
      now,
      windowMs: this.env.OTP_WINDOW_MS,
      cooldownMs: this.env.OTP_RESEND_COOLDOWN_MS,
      phoneMax: this.env.OTP_PHONE_MAX_PER_WINDOW,
      deviceMax: this.env.OTP_DEVICE_MAX_PER_WINDOW,
      ipMax: this.env.OTP_IP_MAX_PER_WINDOW,
      lockoutMs: this.env.OTP_LOCKOUT_MS
    });
    if (!result.allowed) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many OTP requests. Please wait before trying again.', {
        retryAt: (result.lockedUntil ?? result.resendAvailableAt).toISOString(),
        reason: result.reason
      });
    }
    return {
      requestId: result.requestId,
      resendAvailableAt: result.resendAvailableAt.toISOString(),
      fictionalTestNumber: this.env.FIREBASE_FICTIONAL_TEST_NUMBERS.includes(input.phoneNumber)
    };
  }

  requiredConsents(user: StoredUser) {
    const consentVersions = user.consentVersions ?? {};
    const required = [];
    if (consentVersions.terms !== this.env.LEGAL_TERMS_VERSION) required.push({ consentType: 'terms' as const, version: this.env.LEGAL_TERMS_VERSION });
    if (consentVersions.privacy !== this.env.LEGAL_PRIVACY_VERSION) required.push({ consentType: 'privacy' as const, version: this.env.LEGAL_PRIVACY_VERSION });
    return required;
  }

  legalVersions() {
    return {
      terms: this.env.LEGAL_TERMS_VERSION,
      privacy: this.env.LEGAL_PRIVACY_VERSION,
      age: this.env.LEGAL_AGE_VERSION
    };
  }

  private async getExistingUser(userId: string) {
    const user = await this.repository.findUserById(userId);
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User was not found');
    return user;
  }
}

export const toUserDto = (user: StoredUser): UserDto => ({
  id: user.id,
  ...(user.phoneMasked ? { phoneMasked: user.phoneMasked } : {}),
  phoneVerified: Boolean(user.phoneVerifiedAt),
  roles: user.roles,
  activeRole: user.activeRole,
  language: user.language,
  ...(user.displayName ? { displayName: user.displayName } : {}),
  age18Declared: Boolean(user.age18DeclaredAt),
  status: user.status,
  memberSince: user.memberSince.toISOString()
});

export const toConsentRecordDto = (record: ConsentRecord): ConsentRecordDto => ({
  id: record.id,
  consentType: record.consentType,
  version: record.version,
  granted: record.granted,
  recordedAt: record.grantedAt.toISOString(),
  language: record.language,
  source: record.source
});

const toAuthenticatedUser = (user: StoredUser, mfaVerified: boolean): AuthenticatedUser => ({
  id: user.id,
  providerUid: user.providerUid,
  ...(user.phoneHash ? { phoneHash: user.phoneHash } : {}),
  ...(user.phoneMasked ? { phoneMasked: user.phoneMasked } : {}),
  roles: user.roles,
  activeRole: user.activeRole,
  phoneVerified: Boolean(user.phoneVerifiedAt),
  mfaVerified,
  language: user.language,
  ...(user.age18DeclaredAt ? { age18DeclaredAt: user.age18DeclaredAt } : {}),
  status: user.status
});

const addSelfSelectableRole = (roles: UserRole[], activeRole: SelfSelectableRole): UserRole[] => {
  if (!selfSelectableRoles.includes(activeRole)) return roles;
  return roles.includes(activeRole) ? roles : [...roles, activeRole];
};

const withoutUndefined = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;

export const sessionEnvelope = (service: SessionService, user: StoredUser) => ({
  user: toUserDto(user),
  permissions: permissionsForRoles(user.roles),
  requiredConsents: service.requiredConsents(user),
  remoteConfig: {
    legalVersions: service.legalVersions()
  }
});
