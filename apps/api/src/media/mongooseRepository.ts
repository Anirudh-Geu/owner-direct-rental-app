import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import {
  approvedListingPhotoFormats,
  approvedListingPhotoMimeTypes,
  guidedPhotoLabels,
} from '@rental/contracts';
import {
  MediaListingStateConflictError,
  type CreateMediaResult,
  type DeleteMarkResult,
  type DeleteIdempotencyBeginResult,
  type DeleteIdempotencyStoredResult,
  type MediaCreateInput,
  type MediaListSnapshot,
  type MediaRepository,
  type ReorderMediaResult,
  type StoredMediaAsset,
} from './repository.js';

interface MediaAssetDocument {
  _id: Types.ObjectId;
  listingId: string;
  ownerId: string;
  provider: 'cloudinary' | 'memory';
  providerAssetId: string;
  publicId: string;
  resourceType: 'image';
  format: StoredMediaAsset['format'];
  mimeType: StoredMediaAsset['mimeType'];
  bytes: number;
  width: number;
  height: number;
  guidedLabel?: StoredMediaAsset['guidedLabel'];
  slot: number;
  sortOrder: number;
  status: StoredMediaAsset['status'];
  version: number;
  orderVersion: number;
  deleteFailureReason?: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
}

interface MediaListingStateDocument {
  _id: Types.ObjectId;
  listingId: string;
  ownerId: string;
  activeCount: number;
  orderVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

interface MediaDeleteIdempotencyDocument {
  _id: Types.ObjectId;
  key: string;
  ownerId: string;
  listingId: string;
  mediaId: string;
  requestFingerprint: string;
  status: 'in_progress' | 'retryable' | 'stored';
  leaseExpiresAt?: Date;
  lastFailureReason?: string;
  result?: DeleteIdempotencyStoredResult;
  createdAt: Date;
  updatedAt: Date;
}

const mediaStatuses = ['ready', 'delete_pending', 'deleted', 'rejected'] as const;
const mediaProviders = ['cloudinary', 'memory'] as const;
const activeStatusFilter = { status: { $in: ['ready', 'delete_pending'] } } as const;

const mediaAssetSchema = new Schema<MediaAssetDocument>(
  {
    listingId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    provider: { type: String, enum: mediaProviders, required: true, index: true },
    providerAssetId: { type: String, required: true },
    publicId: { type: String, required: true },
    resourceType: { type: String, enum: ['image'], required: true },
    format: { type: String, enum: approvedListingPhotoFormats, required: true },
    mimeType: { type: String, enum: approvedListingPhotoMimeTypes, required: true },
    bytes: { type: Number, required: true, min: 1 },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
    guidedLabel: { type: String, enum: guidedPhotoLabels },
    slot: { type: Number, required: true, min: 0 },
    sortOrder: { type: Number, required: true, min: 0 },
    status: { type: String, enum: mediaStatuses, required: true, index: true },
    version: { type: Number, required: true, min: 1 },
    orderVersion: { type: Number, required: true, min: 1 },
    deleteFailureReason: String,
    deletedAt: Date,
  },
  { timestamps: true, collection: 'mediaAssets' },
);

mediaAssetSchema.index({ listingId: 1, sortOrder: 1, status: 1 });
mediaAssetSchema.index({ ownerId: 1, createdAt: -1 });
mediaAssetSchema.index({ provider: 1, providerAssetId: 1 }, { unique: true });
mediaAssetSchema.index({ provider: 1, publicId: 1 }, { unique: true });
mediaAssetSchema.index(
  { listingId: 1, ownerId: 1, slot: 1 },
  { unique: true, partialFilterExpression: activeStatusFilter },
);
mediaAssetSchema.index(
  { listingId: 1, ownerId: 1, sortOrder: 1 },
  { unique: true, partialFilterExpression: activeStatusFilter },
);
mediaAssetSchema.index({ status: 1, updatedAt: -1 });
mediaAssetSchema.index({ listingId: 1, ownerId: 1, orderVersion: 1 });

const mediaListingStateSchema = new Schema<MediaListingStateDocument>(
  {
    listingId: { type: String, required: true },
    ownerId: { type: String, required: true },
    activeCount: { type: Number, required: true, min: 0 },
    orderVersion: { type: Number, required: true, min: 1 },
  },
  { timestamps: true, collection: 'mediaListingStates' },
);

mediaListingStateSchema.index({ listingId: 1, ownerId: 1 }, { unique: true });

const mediaDeleteIdempotencySchema = new Schema<MediaDeleteIdempotencyDocument>(
  {
    key: { type: String, required: true },
    ownerId: { type: String, required: true },
    listingId: { type: String, required: true },
    mediaId: { type: String, required: true },
    requestFingerprint: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'retryable', 'stored'], required: true },
    leaseExpiresAt: Date,
    lastFailureReason: String,
    result: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'mediaDeleteIdempotencyKeys' },
);

mediaDeleteIdempotencySchema.index({ key: 1 }, { unique: true });
mediaDeleteIdempotencySchema.index({ ownerId: 1, listingId: 1, mediaId: 1, updatedAt: -1 });
mediaDeleteIdempotencySchema.index({ status: 1, leaseExpiresAt: 1 });

export const getMediaModels = () => ({
  MediaAsset:
    (mongoose.models.MediaAsset as Model<MediaAssetDocument> | undefined) ??
    model<MediaAssetDocument>('MediaAsset', mediaAssetSchema),
  MediaListingState:
    (mongoose.models.MediaListingState as Model<MediaListingStateDocument> | undefined) ??
    model<MediaListingStateDocument>('MediaListingState', mediaListingStateSchema),
  MediaDeleteIdempotency:
    (mongoose.models.MediaDeleteIdempotency as Model<MediaDeleteIdempotencyDocument> | undefined) ??
    model<MediaDeleteIdempotencyDocument>('MediaDeleteIdempotency', mediaDeleteIdempotencySchema),
});

export class MongooseMediaRepository implements MediaRepository {
  private readonly models = getMediaModels();

  constructor(
    private readonly faults: {
      failDeleteFinalizationBeforeIdempotency?: () => boolean;
      beforeCreateDraftGuard?: () => Promise<void>;
      beforeFinalizeDeleteCommit?: () => Promise<void>;
      beforeReorderCommit?: () => Promise<void>;
    } = {},
  ) {}

  async findByProviderPublicId(provider: StoredMediaAsset['provider'], publicId: string) {
    const record = await this.models.MediaAsset.findOne({
      provider,
      publicId,
    }).lean<MediaAssetDocument | null>();
    return record ? toStoredMediaAsset(record) : null;
  }

  async listActiveForListing(listingId: string, ownerId: string) {
    const records = await this.models.MediaAsset.find({
      listingId,
      ownerId,
      status: { $in: ['ready', 'delete_pending'] },
    })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean<MediaAssetDocument[]>();
    return records.map(toStoredMediaAsset);
  }

  async getListingOrderVersion(listingId: string, ownerId: string) {
    return this.currentOrderVersion(listingId, ownerId);
  }

  async listActiveForListingSnapshot(
    listingId: string,
    ownerId: string,
  ): Promise<MediaListSnapshot> {
    await this.ensureListingState(listingId, ownerId);
    return this.withRetryableTransaction(async (session) => {
      const records = await this.models.MediaAsset.find({
          listingId,
          ownerId,
          status: { $in: ['ready', 'delete_pending'] },
        })
        .sort({ sortOrder: 1, createdAt: 1 })
        .session(session)
        .lean<MediaAssetDocument[]>();
      const state = await this.models.MediaListingState.findOne({ listingId, ownerId })
        .session(session)
        .lean<Pick<MediaListingStateDocument, 'orderVersion'> | null>();
      return {
        assets: records.map(toStoredMediaAsset),
        orderVersion: state?.orderVersion ?? 1,
      };
    });
  }

  async createCompletedAsset(
    input: MediaCreateInput,
    maxPhotos: number,
  ): Promise<CreateMediaResult> {
    await this.ensureListingState(input.listingId, input.ownerId);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        let result: CreateMediaResult | undefined;
        await session.withTransaction(async () => {
          await this.faults.beforeCreateDraftGuard?.();
          if (!(await assertListingDraftInSession(input.listingId, input.ownerId, session))) {
            result = { ok: false, reason: 'invalid_state' };
            return;
          }
          const existing = await this.models.MediaAsset.findOne(providerIdentityFilter(input))
            .session(session)
            .lean<MediaAssetDocument | null>();
          if (existing) {
            result =
              existing.ownerId === input.ownerId && existing.listingId === input.listingId
                ? { ok: true, asset: toStoredMediaAsset(existing) }
                : { ok: false, reason: 'provider_asset_conflict' };
            return;
          }

          const state = await this.models.MediaListingState.findOneAndUpdate(
            {
              listingId: input.listingId,
              ownerId: input.ownerId,
              activeCount: { $lt: maxPhotos },
            },
            { $inc: { activeCount: 1, orderVersion: 1 } },
            { new: true, session },
          ).lean<MediaListingStateDocument | null>();
          if (!state) {
            result = { ok: false, reason: 'max_photos_exceeded' };
            return;
          }

          const active = await this.activeQuery(input.listingId, input.ownerId)
            .sort({ sortOrder: 1 })
            .session(session)
            .lean<MediaAssetDocument[]>();
          const slot = firstFreeSlot(
            active.map((asset) => asset.slot),
            maxPhotos,
          );
          if (slot === undefined) {
            result = { ok: false, reason: 'max_photos_exceeded' };
            throw new Error('Media slot state is inconsistent');
          }

          const nextVersion = state.orderVersion;
          await this.models.MediaAsset.updateMany(
            activeFilter(input.listingId, input.ownerId),
            { $set: { orderVersion: nextVersion } },
            { session },
          );
          const [record] = await this.models.MediaAsset.create(
            [
              {
                ...input,
                slot,
                sortOrder: state.activeCount - 1,
                status: 'ready',
                version: 1,
                orderVersion: nextVersion,
              },
            ],
            { session },
          );
          if (!record) throw new Error('Media asset creation failed');
          result = { ok: true, asset: toStoredMediaAsset(record.toObject()) };
        });
        return result ?? { ok: false, reason: 'max_photos_exceeded' };
      } catch (error) {
        const duplicateResult = await this.resultForDuplicateCreate(error, input);
        if (duplicateResult) return duplicateResult;
        if (isRetryableMongoError(error) && attempt < 4) continue;
        throw error;
      } finally {
        await session.endSession();
      }
    }
    return { ok: false, reason: 'max_photos_exceeded' };
  }

  async reorderListingMedia(input: {
    listingId: string;
    ownerId: string;
    orderedMediaIds: string[];
    expectedVersion: number;
  }): Promise<ReorderMediaResult> {
    await this.ensureListingState(input.listingId, input.ownerId);
    return this.withRetryableTransaction(async (session) => {
      const state = await this.models.MediaListingState.findOne({
        listingId: input.listingId,
        ownerId: input.ownerId,
      })
        .session(session)
        .lean<MediaListingStateDocument | null>();
      const currentVersion = state?.orderVersion ?? 1;
      if (currentVersion !== input.expectedVersion) {
        return { ok: false, reason: 'version_conflict', currentVersion };
      }

      const active = await this.activeQuery(input.listingId, input.ownerId)
        .session(session)
        .lean<MediaAssetDocument[]>();
      const activeIds = active.map((asset) => asset._id.toString()).sort();
      const requestedIds = [...input.orderedMediaIds].sort();
      if (
        active.length !== input.orderedMediaIds.length ||
        activeIds.some((id, index) => id !== requestedIds[index])
      ) {
        return { ok: false, reason: 'not_found_or_forbidden' };
      }
      await this.faults.beforeReorderCommit?.();
      if (!(await assertListingDraftInSession(input.listingId, input.ownerId, session))) {
        return { ok: false, reason: 'invalid_state' };
      }

      const nextVersion = currentVersion + 1;
      await this.models.MediaListingState.updateOne(
        { listingId: input.listingId, ownerId: input.ownerId },
        { $set: { orderVersion: nextVersion } },
        { session },
      );
      const temporaryBase = input.orderedMediaIds.length + 10_000;
      await this.models.MediaAsset.bulkWrite(
        input.orderedMediaIds.map((id, sortOrder) => ({
          updateOne: {
            filter: { _id: id, listingId: input.listingId, ownerId: input.ownerId },
            update: { $set: { sortOrder: temporaryBase + sortOrder } },
          },
        })),
        { session },
      );
      await this.models.MediaAsset.bulkWrite(
        input.orderedMediaIds.map((id, sortOrder) => ({
          updateOne: {
            filter: { _id: id, listingId: input.listingId, ownerId: input.ownerId },
            update: { $set: { sortOrder, orderVersion: nextVersion }, $inc: { version: 1 } },
          },
        })),
        { session },
      );
      const updated = await this.activeQuery(input.listingId, input.ownerId)
        .sort({ sortOrder: 1 })
        .session(session)
        .lean<MediaAssetDocument[]>();
      return { ok: true, assets: updated.map(toStoredMediaAsset), orderVersion: nextVersion };
    });
  }

  async markDeletePending(
    mediaId: string,
    ownerId: string,
    listingId: string,
  ): Promise<DeleteMarkResult> {
    if (!Types.ObjectId.isValid(mediaId)) return { ok: false, reason: 'not_found_or_forbidden' };
    return this.withRetryableTransaction(async (session) => {
      if (!(await assertListingDraftInSession(listingId, ownerId, session))) {
        return { ok: false, reason: 'invalid_state' };
      }
      const deleted = await this.models.MediaAsset.findOne({
        _id: mediaId,
        ownerId,
        listingId,
        status: 'deleted',
      })
        .session(session)
        .lean<MediaAssetDocument | null>();
      if (deleted) return { ok: true, asset: toStoredMediaAsset(deleted), alreadyDeleted: true };

      const record = await this.models.MediaAsset.findOneAndUpdate(
        { _id: mediaId, ownerId, listingId, status: { $in: ['ready', 'delete_pending'] } },
        { $set: { status: 'delete_pending' }, $inc: { version: 1 } },
        { new: true, session },
      ).lean<MediaAssetDocument | null>();
      return record
        ? { ok: true, asset: toStoredMediaAsset(record), alreadyDeleted: false }
        : { ok: false, reason: 'not_found_or_forbidden' };
    });
  }

  async markDeleted(mediaId: string, ownerId: string, listingId: string) {
    await this.ensureListingState(listingId, ownerId);
    return this.withRetryableTransaction(async (session) => {
      if (!(await assertListingDraftInSession(listingId, ownerId, session))) {
        throw new MediaListingStateConflictError();
      }
      const current = await this.models.MediaAsset.findOne({ _id: mediaId, ownerId, listingId })
        .session(session)
        .lean<MediaAssetDocument | null>();
      if (!current) throw new Error('Media asset not found');
      if (current.status === 'deleted') return toStoredMediaAsset(current);

      const state = await this.models.MediaListingState.findOneAndUpdate(
        { listingId, ownerId, activeCount: { $gt: 0 } },
        { $inc: { activeCount: -1, orderVersion: 1 } },
        { new: true, session },
      ).lean<MediaListingStateDocument | null>();
      if (!state) throw new Error('Media listing state not found');

      const now = new Date();
      const deleted = await this.models.MediaAsset.findOneAndUpdate(
        { _id: mediaId, ownerId, listingId },
        {
          $set: {
            status: 'deleted',
            deletedAt: now,
            orderVersion: state.orderVersion,
          },
          $unset: { deleteFailureReason: 1 },
          $inc: { version: 1 },
        },
        { new: true, session },
      ).lean<MediaAssetDocument | null>();
      if (!deleted) throw new Error('Media asset not found');

      const remaining = await this.activeQuery(listingId, ownerId)
        .sort({ sortOrder: 1, createdAt: 1 })
        .session(session)
        .lean<MediaAssetDocument[]>();
      await this.compactActiveOrder(remaining, state.orderVersion, session);
      return toStoredMediaAsset(deleted);
    });
  }

  async finalizeDeletedMedia(input: {
    mediaId: string;
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    result: DeleteIdempotencyStoredResult;
  }) {
    await this.ensureListingState(input.listingId, input.ownerId);
    return this.withRetryableTransaction(async (session) => {
      if (!(await assertListingDraftInSession(input.listingId, input.ownerId, session))) {
        throw new MediaListingStateConflictError();
      }
      await this.faults.beforeFinalizeDeleteCommit?.();
      const current = await this.models.MediaAsset.findOne({
        _id: input.mediaId,
        ownerId: input.ownerId,
        listingId: input.listingId,
      })
        .session(session)
        .lean<MediaAssetDocument | null>();
      if (!current) throw new Error('Media asset not found');

      let stored = current;
      if (current.status !== 'deleted') {
        const state = await this.models.MediaListingState.findOneAndUpdate(
          { listingId: input.listingId, ownerId: input.ownerId, activeCount: { $gt: 0 } },
          { $inc: { activeCount: -1, orderVersion: 1 } },
          { new: true, session },
        ).lean<MediaListingStateDocument | null>();
        if (!state) throw new Error('Media listing state not found');

        const now = new Date();
        const deleted = await this.models.MediaAsset.findOneAndUpdate(
          {
            _id: input.mediaId,
            ownerId: input.ownerId,
            listingId: input.listingId,
            status: 'delete_pending',
          },
          {
            $set: {
              status: 'deleted',
              deletedAt: now,
              orderVersion: state.orderVersion,
            },
            $unset: { deleteFailureReason: 1 },
            $inc: { version: 1 },
          },
          { new: true, session },
        ).lean<MediaAssetDocument | null>();
        if (!deleted) throw new Error('Media asset is not pending deletion');

        const remaining = await this.activeQuery(input.listingId, input.ownerId)
          .sort({ sortOrder: 1, createdAt: 1 })
          .session(session)
          .lean<MediaAssetDocument[]>();
        await this.compactActiveOrder(remaining, state.orderVersion, session);
        stored = deleted;
      }

      if (this.faults.failDeleteFinalizationBeforeIdempotency?.()) {
        throw new Error('Injected delete finalization fault');
      }

      const idempotency = await this.models.MediaDeleteIdempotency.updateOne(
        {
          key: input.idempotencyKey,
          ownerId: input.ownerId,
          listingId: input.listingId,
          mediaId: input.mediaId,
        },
        {
          $set: { status: 'stored', result: input.result },
          $unset: { leaseExpiresAt: 1, lastFailureReason: 1 },
        },
        { session },
      );
      if (idempotency.matchedCount === 0) throw new Error('Idempotency record not found');

      return toStoredMediaAsset(stored);
    });
  }

  async markDeleteFailed(mediaId: string, ownerId: string, reason: string) {
    const record = await this.models.MediaAsset.findOneAndUpdate(
      { _id: mediaId, ownerId, status: 'delete_pending' },
      {
        $set: { deleteFailureReason: reason.slice(0, 200) },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<MediaAssetDocument | null>();
    return record ? toStoredMediaAsset(record) : null;
  }

  async beginDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    listingId: string;
    mediaId: string;
    requestFingerprint: string;
    now: Date;
    leaseExpiresAt: Date;
  }): Promise<DeleteIdempotencyBeginResult> {
    try {
      await this.models.MediaDeleteIdempotency.create({
        key: input.key,
        ownerId: input.ownerId,
        listingId: input.listingId,
        mediaId: input.mediaId,
        requestFingerprint: input.requestFingerprint,
        status: 'in_progress',
        leaseExpiresAt: input.leaseExpiresAt,
      });
      return { action: 'start' };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    const existing = await this.models.MediaDeleteIdempotency.findOne({
      key: input.key,
    }).lean<MediaDeleteIdempotencyDocument | null>();
    if (!existing) return { action: 'in_progress' };
    if (
      existing.ownerId !== input.ownerId ||
      existing.listingId !== input.listingId ||
      existing.mediaId !== input.mediaId ||
      existing.requestFingerprint !== input.requestFingerprint
    ) {
      return { action: 'conflict' };
    }
    if (existing.status === 'stored' && existing.result) {
      return { action: 'replay', result: existing.result };
    }
    if (existing.status === 'retryable' || (existing.leaseExpiresAt ?? input.now) <= input.now) {
      const reclaimed = await this.models.MediaDeleteIdempotency.findOneAndUpdate(
        {
          key: input.key,
          ownerId: input.ownerId,
          listingId: input.listingId,
          mediaId: input.mediaId,
          requestFingerprint: input.requestFingerprint,
          $or: [{ status: 'retryable' }, { status: 'in_progress', leaseExpiresAt: { $lte: input.now } }],
        },
        {
          $set: { status: 'in_progress', leaseExpiresAt: input.leaseExpiresAt },
          $unset: { lastFailureReason: 1 },
        },
        { new: true },
      ).lean<MediaDeleteIdempotencyDocument | null>();
      return reclaimed ? { action: 'start' } : { action: 'in_progress' };
    }
    return { action: 'in_progress' };
  }

  async finishDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    result: DeleteIdempotencyStoredResult;
  }) {
    const updated = await this.models.MediaDeleteIdempotency.updateOne(
      { key: input.key, ownerId: input.ownerId },
      {
        $set: { status: 'stored', result: input.result },
        $unset: { leaseExpiresAt: 1, lastFailureReason: 1 },
      },
    );
    if (updated.matchedCount === 0) throw new Error('Idempotency record not found');
  }

  async releaseDeleteIdempotency(input: { key: string; ownerId: string; reason: string }) {
    await this.models.MediaDeleteIdempotency.updateOne(
      { key: input.key, ownerId: input.ownerId, status: 'in_progress' },
      {
        $set: {
          status: 'retryable',
          leaseExpiresAt: new Date(0),
          lastFailureReason: input.reason.slice(0, 200),
        },
      },
    );
  }

  private async ensureListingState(listingId: string, ownerId: string) {
    const existing = await this.models.MediaListingState.exists({ listingId, ownerId });
    if (existing) return;
    const [activeCount, currentVersion] = await Promise.all([
      this.models.MediaAsset.countDocuments(activeFilter(listingId, ownerId)),
      this.currentOrderVersion(listingId, ownerId),
    ]);
    try {
      await this.models.MediaListingState.updateOne(
        { listingId, ownerId },
        { $setOnInsert: { activeCount, orderVersion: currentVersion } },
        { upsert: true },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  private async resultForDuplicateCreate(
    error: unknown,
    input: MediaCreateInput,
  ): Promise<CreateMediaResult | undefined> {
    if (!isDuplicateKeyError(error)) return undefined;
    const existing = await this.models.MediaAsset.findOne(providerIdentityFilter(input)).lean<
      MediaAssetDocument | null
    >();
    if (!existing) return undefined;
    const asset = toStoredMediaAsset(existing);
    return asset.ownerId === input.ownerId && asset.listingId === input.listingId
      ? { ok: true, asset }
      : { ok: false, reason: 'provider_asset_conflict' };
  }

  private activeQuery(listingId: string, ownerId: string) {
    return this.models.MediaAsset.find(activeFilter(listingId, ownerId));
  }

  private async compactActiveOrder(
    active: MediaAssetDocument[],
    orderVersion: number,
    session: mongoose.ClientSession,
  ) {
    if (active.length === 0) return;
    const temporaryBase = active.length + 10_000;
    await this.models.MediaAsset.bulkWrite(
      active.map((asset, index) => ({
        updateOne: {
          filter: { _id: asset._id },
          update: { $set: { sortOrder: temporaryBase + index } },
        },
      })),
      { session },
    );
    await this.models.MediaAsset.bulkWrite(
      active.map((asset, sortOrder) => ({
        updateOne: {
          filter: { _id: asset._id },
          update: { $set: { sortOrder, orderVersion } },
        },
      })),
      { session },
    );
  }

  private async withRetryableTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        let result: T | undefined;
        await session.withTransaction(async () => {
          result = await work(session);
        });
        return result as T;
      } catch (error) {
        if (isRetryableMongoError(error) && attempt < 4) continue;
        throw error;
      } finally {
        await session.endSession();
      }
    }
    throw new Error('MongoDB transaction retry limit exceeded');
  }

  private async currentOrderVersion(listingId: string, ownerId: string) {
    const state = await this.models.MediaListingState.findOne({ listingId, ownerId }).lean<Pick<
      MediaListingStateDocument,
      'orderVersion'
    > | null>();
    if (state) return state.orderVersion;
    const latest = await this.models.MediaAsset.findOne({ listingId, ownerId })
      .sort({ orderVersion: -1 })
      .lean<Pick<MediaAssetDocument, 'orderVersion'> | null>();
    return latest?.orderVersion ?? 1;
  }
}

export const toStoredMediaAsset = (record: MediaAssetDocument): StoredMediaAsset => ({
  id: record._id.toString(),
  listingId: record.listingId,
  ownerId: record.ownerId,
  provider: record.provider,
  providerAssetId: record.providerAssetId,
  publicId: record.publicId,
  resourceType: record.resourceType,
  format: record.format,
  mimeType: record.mimeType,
  bytes: record.bytes,
  width: record.width,
  height: record.height,
  ...(record.guidedLabel ? { guidedLabel: record.guidedLabel } : {}),
  sortOrder: record.sortOrder,
  status: record.status,
  version: record.version,
  orderVersion: record.orderVersion,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  ...(record.deletedAt ? { deletedAt: record.deletedAt } : {}),
  ...(record.deleteFailureReason ? { deleteFailureReason: record.deleteFailureReason } : {}),
});

const activeFilter = (listingId: string, ownerId: string) => ({
  listingId,
  ownerId,
  status: { $in: ['ready', 'delete_pending'] },
});

const providerIdentityFilter = (input: MediaCreateInput) => ({
  provider: input.provider,
  $or: [{ publicId: input.publicId }, { providerAssetId: input.providerAssetId }],
});

const assertListingDraftInSession = async (
  listingId: string,
  ownerId: string,
  session: mongoose.ClientSession,
) => {
  if (!Types.ObjectId.isValid(listingId)) return false;
  const listing = await mongoose.connection.collection('properties').updateOne(
    {
      _id: new Types.ObjectId(listingId),
      ownerId,
      status: 'draft',
    },
    { $inc: { mediaMutationVersion: 1 } },
    { session },
  );
  return listing.matchedCount === 1;
};

const firstFreeSlot = (usedSlots: number[], maxPhotos: number) => {
  const used = new Set(usedSlots);
  for (let slot = 0; slot < maxPhotos; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return undefined;
};

const isDuplicateKeyError = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;

const isRetryableMongoError = (error: unknown) =>
  isDuplicateKeyError(error) ||
  hasMongoErrorLabel(error, 'TransientTransactionError') ||
  hasMongoErrorLabel(error, 'UnknownTransactionCommitResult');

const hasMongoErrorLabel = (error: unknown, label: string) =>
  typeof error === 'object' &&
  error !== null &&
  'hasErrorLabel' in error &&
  typeof error.hasErrorLabel === 'function' &&
  error.hasErrorLabel(label);
