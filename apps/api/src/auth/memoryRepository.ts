import { opaqueId } from './hash.js';
import type { AuthRepository, ConsentRecord, DataRequest, OtpAttemptInput, OtpAttemptResult, StoredUser } from './repository.js';

type OtpAttempt = { phoneHash: string; deviceHash: string; ipHash: string; at: Date };

export class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, StoredUser>();
  private readonly consents: ConsentRecord[] = [];
  private readonly dataRequests: DataRequest[] = [];
  private readonly otpAttempts: OtpAttempt[] = [];
  private readonly otpLocks = new Map<string, Date>();

  async findUserByProviderUid(providerUid: string) {
    return [...this.users.values()].find((user) => user.providerUid === providerUid) ?? null;
  }

  async findUserById(userId: string) {
    return this.users.get(userId) ?? null;
  }

  async createUser(input: Omit<StoredUser, 'id'>) {
    const user = { ...input, id: opaqueId() };
    this.users.set(user.id, user);
    return user;
  }

  async updateUser(userId: string, patch: Partial<Omit<StoredUser, 'id' | 'providerUid' | 'memberSince'>>) {
    const current = this.users.get(userId);
    if (!current) throw new Error('User not found');
    const updated = { ...current, ...patch };
    this.users.set(userId, updated);
    return updated;
  }

  async createConsentRecord(input: Omit<ConsentRecord, 'id'>) {
    const record = { ...input, id: opaqueId() };
    this.consents.push(record);
    return record;
  }

  async listConsentRecords(userId: string) {
    return this.consents.filter((record) => record.userId === userId).sort((a, b) => b.grantedAt.getTime() - a.grantedAt.getTime());
  }

  async findDataRequestByIdempotencyKey(userId: string, type: DataRequest['type'], idempotencyKey: string) {
    return this.dataRequests.find((request) => request.userId === userId && request.type === type && request.idempotencyKey === idempotencyKey) ?? null;
  }

  async createDataRequest(input: Omit<DataRequest, 'id' | 'createdAt'>) {
    const request = { ...input, id: opaqueId(), createdAt: new Date() };
    this.dataRequests.push(request);
    return request;
  }

  async recordOtpAttempt(input: OtpAttemptInput): Promise<OtpAttemptResult> {
    const lockedUntil = this.getActiveLock(input);
    const requestId = opaqueId();
    const resendAvailableAt = new Date(input.now.getTime() + input.cooldownMs);
    if (lockedUntil) return { allowed: false, requestId, resendAvailableAt, lockedUntil, reason: 'phone' };

    const windowStart = input.now.getTime() - input.windowMs;
    const recent = this.otpAttempts.filter((attempt) => attempt.at.getTime() >= windowStart);
    const lastForPhone = recent
      .filter((attempt) => attempt.phoneHash === input.phoneHash)
      .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    if (lastForPhone && input.now.getTime() - lastForPhone.at.getTime() < input.cooldownMs) {
      return { allowed: false, requestId, resendAvailableAt, reason: 'cooldown' };
    }

    const checks = [
      { key: `phone:${input.phoneHash}`, reason: 'phone' as const, count: recent.filter((attempt) => attempt.phoneHash === input.phoneHash).length, max: input.phoneMax },
      { key: `device:${input.deviceHash}`, reason: 'device' as const, count: recent.filter((attempt) => attempt.deviceHash === input.deviceHash).length, max: input.deviceMax },
      { key: `ip:${input.ipHash}`, reason: 'ip' as const, count: recent.filter((attempt) => attempt.ipHash === input.ipHash).length, max: input.ipMax }
    ];

    const exceeded = checks.find((check) => check.count >= check.max);
    if (exceeded) {
      const until = new Date(input.now.getTime() + input.lockoutMs);
      this.otpLocks.set(exceeded.key, until);
      return { allowed: false, requestId, resendAvailableAt, lockedUntil: until, reason: exceeded.reason };
    }

    this.otpAttempts.push({ phoneHash: input.phoneHash, deviceHash: input.deviceHash, ipHash: input.ipHash, at: input.now });
    return { allowed: true, requestId, resendAvailableAt };
  }

  private getActiveLock(input: OtpAttemptInput) {
    const keys = [`phone:${input.phoneHash}`, `device:${input.deviceHash}`, `ip:${input.ipHash}`];
    const active = keys.map((key) => this.otpLocks.get(key)).find((until) => until && until.getTime() > input.now.getTime());
    return active;
  }
}
