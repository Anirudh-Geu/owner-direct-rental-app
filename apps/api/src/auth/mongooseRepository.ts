import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import { opaqueId } from './hash.js';
import type { AuthRepository, ConsentRecord, DataRequest, OtpAttemptInput, OtpAttemptResult, StoredUser } from './repository.js';

interface UserDocument {
  _id: Types.ObjectId;
  providerUid: string;
  phoneHash?: string;
  phoneMasked?: string;
  phoneVerifiedAt?: Date;
  roles: StoredUser['roles'];
  activeRole: StoredUser['activeRole'];
  displayName?: string;
  language: StoredUser['language'];
  age18DeclaredAt?: Date;
  status: StoredUser['status'];
  memberSince: Date;
  seekerProfile?: StoredUser['seekerProfile'];
  ownerProfile?: StoredUser['ownerProfile'];
  preferences: StoredUser['preferences'];
  consentVersions?: StoredUser['consentVersions'];
  deletedAt?: Date;
}

interface ConsentDocument {
  _id: Types.ObjectId;
  userId: string;
  consentType: ConsentRecord['consentType'];
  version: string;
  granted: boolean;
  grantedAt: Date;
  language: ConsentRecord['language'];
  source: ConsentRecord['source'];
}

interface DataRequestDocument {
  _id: Types.ObjectId;
  userId: string;
  type: DataRequest['type'];
  status: DataRequest['status'];
  reason?: string;
  idempotencyKey: string;
  dueAt: Date;
  createdAt: Date;
}

interface OtpAttemptDocument {
  _id: Types.ObjectId;
  phoneHash: string;
  deviceHash: string;
  ipHash: string;
  at: Date;
  expiresAt: Date;
}

interface OtpLockDocument {
  _id: Types.ObjectId;
  key: string;
  lockedUntil: Date;
  expiresAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    providerUid: { type: String, required: true, unique: true, index: true },
    phoneHash: { type: String, unique: true, sparse: true },
    phoneMasked: String,
    phoneVerifiedAt: Date,
    roles: { type: [String], required: true },
    activeRole: { type: String, required: true },
    displayName: String,
    language: { type: String, required: true },
    age18DeclaredAt: Date,
    status: { type: String, required: true, index: true },
    memberSince: { type: Date, required: true },
    seekerProfile: { preferredCities: [String] },
    ownerProfile: { businessName: String, managerName: String },
    preferences: { marketingConsent: { type: Boolean, required: true }, analyticsOptIn: { type: Boolean, required: true } },
    consentVersions: { terms: String, privacy: String, marketing: String, age: String },
    deletedAt: Date
  },
  { timestamps: true }
);

const consentSchema = new Schema<ConsentDocument>({
  userId: { type: String, required: true, index: true },
  consentType: { type: String, required: true, index: true },
  version: { type: String, required: true },
  granted: { type: Boolean, required: true },
  grantedAt: { type: Date, required: true },
  language: { type: String, required: true },
  source: { type: String, required: true }
});

const dataRequestSchema = new Schema<DataRequestDocument>({
  userId: { type: String, required: true, index: true },
  type: { type: String, required: true, index: true },
  status: { type: String, required: true, index: true },
  reason: String,
  idempotencyKey: { type: String, required: true },
  dueAt: { type: Date, required: true },
  createdAt: { type: Date, required: true }
});
dataRequestSchema.index({ userId: 1, type: 1, idempotencyKey: 1 }, { unique: true });

const otpAttemptSchema = new Schema<OtpAttemptDocument>({
  phoneHash: { type: String, required: true, index: true },
  deviceHash: { type: String, required: true, index: true },
  ipHash: { type: String, required: true, index: true },
  at: { type: Date, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
});

const otpLockSchema = new Schema<OtpLockDocument>({
  key: { type: String, required: true, unique: true },
  lockedUntil: { type: Date, required: true },
  expiresAt: { type: Date, required: true, expires: 0 }
});

const UserModel: Model<UserDocument> = (mongoose.models.User as Model<UserDocument> | undefined) ?? model<UserDocument>('User', userSchema);
const ConsentModel: Model<ConsentDocument> =
  (mongoose.models.ConsentRecord as Model<ConsentDocument> | undefined) ?? model<ConsentDocument>('ConsentRecord', consentSchema);
const DataRequestModel: Model<DataRequestDocument> =
  (mongoose.models.DataRequest as Model<DataRequestDocument> | undefined) ?? model<DataRequestDocument>('DataRequest', dataRequestSchema);
const OtpAttemptModel: Model<OtpAttemptDocument> =
  (mongoose.models.OtpAttempt as Model<OtpAttemptDocument> | undefined) ?? model<OtpAttemptDocument>('OtpAttempt', otpAttemptSchema);
const OtpLockModel: Model<OtpLockDocument> =
  (mongoose.models.OtpLock as Model<OtpLockDocument> | undefined) ?? model<OtpLockDocument>('OtpLock', otpLockSchema);

export class MongooseAuthRepository implements AuthRepository {
  async findUserByProviderUid(providerUid: string) {
    const user = await UserModel.findOne({ providerUid }).lean<UserDocument | null>();
    return user ? toStoredUser(user) : null;
  }

  async findUserById(userId: string) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const user = await UserModel.findById(userId).lean<UserDocument | null>();
    return user ? toStoredUser(user) : null;
  }

  async createUser(input: Omit<StoredUser, 'id'>) {
    const user = await UserModel.create(input);
    return toStoredUser(user.toObject());
  }

  async updateUser(userId: string, patch: Partial<Omit<StoredUser, 'id' | 'providerUid' | 'memberSince'>>) {
    const user = await UserModel.findByIdAndUpdate(userId, patch, { new: true, runValidators: true }).lean<UserDocument | null>();
    if (!user) throw new Error('User not found');
    return toStoredUser(user);
  }

  async createConsentRecord(input: Omit<ConsentRecord, 'id'>) {
    const record = await ConsentModel.create(input);
    return toConsentRecord(record.toObject());
  }

  async listConsentRecords(userId: string) {
    const records = await ConsentModel.find({ userId }).sort({ grantedAt: -1 }).lean<ConsentDocument[]>();
    return records.map(toConsentRecord);
  }

  async findDataRequestByIdempotencyKey(userId: string, type: DataRequest['type'], idempotencyKey: string) {
    const request = await DataRequestModel.findOne({ userId, type, idempotencyKey }).lean<DataRequestDocument | null>();
    return request ? toDataRequest(request) : null;
  }

  async createDataRequest(input: Omit<DataRequest, 'id' | 'createdAt'>) {
    const request = await DataRequestModel.create({ ...input, createdAt: new Date() });
    return toDataRequest(request.toObject());
  }

  async recordOtpAttempt(input: OtpAttemptInput): Promise<OtpAttemptResult> {
    const requestId = opaqueId();
    const resendAvailableAt = new Date(input.now.getTime() + input.cooldownMs);
    const lockedUntil = await findActiveLock(input);
    if (lockedUntil) return { allowed: false, requestId, resendAvailableAt, lockedUntil, reason: 'phone' };

    const windowStart = new Date(input.now.getTime() - input.windowMs);
    const lastForPhone = await OtpAttemptModel.findOne({ phoneHash: input.phoneHash, at: { $gte: windowStart } }).sort({ at: -1 }).lean<OtpAttemptDocument | null>();
    if (lastForPhone && input.now.getTime() - lastForPhone.at.getTime() < input.cooldownMs) {
      return { allowed: false, requestId, resendAvailableAt, reason: 'cooldown' };
    }

    const [phoneCount, deviceCount, ipCount] = await Promise.all([
      OtpAttemptModel.countDocuments({ phoneHash: input.phoneHash, at: { $gte: windowStart } }),
      OtpAttemptModel.countDocuments({ deviceHash: input.deviceHash, at: { $gte: windowStart } }),
      OtpAttemptModel.countDocuments({ ipHash: input.ipHash, at: { $gte: windowStart } })
    ]);
    const exceeded =
      phoneCount >= input.phoneMax
        ? { key: `phone:${input.phoneHash}`, reason: 'phone' as const }
        : deviceCount >= input.deviceMax
          ? { key: `device:${input.deviceHash}`, reason: 'device' as const }
          : ipCount >= input.ipMax
            ? { key: `ip:${input.ipHash}`, reason: 'ip' as const }
            : null;

    if (exceeded) {
      const until = new Date(input.now.getTime() + input.lockoutMs);
      await OtpLockModel.findOneAndUpdate({ key: exceeded.key }, { key: exceeded.key, lockedUntil: until, expiresAt: until }, { upsert: true });
      return { allowed: false, requestId, resendAvailableAt, lockedUntil: until, reason: exceeded.reason };
    }

    await OtpAttemptModel.create({
      phoneHash: input.phoneHash,
      deviceHash: input.deviceHash,
      ipHash: input.ipHash,
      at: input.now,
      expiresAt: new Date(input.now.getTime() + input.windowMs)
    });
    return { allowed: true, requestId, resendAvailableAt };
  }
}

const toStoredUser = (user: UserDocument): StoredUser => ({
  id: user._id.toString(),
  providerUid: user.providerUid,
  ...(user.phoneHash ? { phoneHash: user.phoneHash } : {}),
  ...(user.phoneMasked ? { phoneMasked: user.phoneMasked } : {}),
  ...(user.phoneVerifiedAt ? { phoneVerifiedAt: user.phoneVerifiedAt } : {}),
  roles: user.roles,
  activeRole: user.activeRole,
  ...(user.displayName ? { displayName: user.displayName } : {}),
  language: user.language,
  ...(user.age18DeclaredAt ? { age18DeclaredAt: user.age18DeclaredAt } : {}),
  status: user.status,
  memberSince: user.memberSince,
  ...(user.seekerProfile ? { seekerProfile: user.seekerProfile } : {}),
  ...(user.ownerProfile ? { ownerProfile: user.ownerProfile } : {}),
  preferences: user.preferences,
  consentVersions: user.consentVersions ?? {},
  ...(user.deletedAt ? { deletedAt: user.deletedAt } : {})
});

const toConsentRecord = (record: ConsentDocument): ConsentRecord => ({
  id: record._id.toString(),
  userId: record.userId,
  consentType: record.consentType,
  version: record.version,
  granted: record.granted,
  grantedAt: record.grantedAt,
  language: record.language,
  source: record.source
});

const toDataRequest = (request: DataRequestDocument): DataRequest => ({
  id: request._id.toString(),
  userId: request.userId,
  type: request.type,
  status: request.status,
  ...(request.reason ? { reason: request.reason } : {}),
  idempotencyKey: request.idempotencyKey,
  dueAt: request.dueAt,
  createdAt: request.createdAt
});

const findActiveLock = async (input: OtpAttemptInput) => {
  const keys = [`phone:${input.phoneHash}`, `device:${input.deviceHash}`, `ip:${input.ipHash}`];
  const lock = await OtpLockModel.findOne({ key: { $in: keys }, lockedUntil: { $gt: input.now } }).lean<OtpLockDocument | null>();
  return lock?.lockedUntil;
};
