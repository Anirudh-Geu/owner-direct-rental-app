import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import {
  approvedListingPhotoFormats,
  approvedListingPhotoMimeTypes,
  guidedPhotoLabels,
} from '@rental/contracts';
import type {
  CreateMediaResult,
  DeleteMarkResult,
  MediaCreateInput,
  MediaRepository,
  ReorderMediaResult,
  StoredMediaAsset,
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
  sortOrder: number;
  status: StoredMediaAsset['status'];
  version: number;
  orderVersion: number;
  deleteFailureReason?: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
}

const mediaStatuses = ['ready', 'delete_pending', 'deleted', 'rejected'] as const;
const mediaProviders = ['cloudinary', 'memory'] as const;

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
mediaAssetSchema.index({ status: 1, updatedAt: -1 });
mediaAssetSchema.index({ listingId: 1, ownerId: 1, orderVersion: 1 });

export const getMediaModels = () => ({
  MediaAsset:
    (mongoose.models.MediaAsset as Model<MediaAssetDocument> | undefined) ??
    model<MediaAssetDocument>('MediaAsset', mediaAssetSchema),
});

export class MongooseMediaRepository implements MediaRepository {
  private readonly models = getMediaModels();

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

  async createCompletedAsset(
    input: MediaCreateInput,
    maxPhotos: number,
  ): Promise<CreateMediaResult> {
    const session = await mongoose.startSession();
    try {
      let created: StoredMediaAsset | undefined;
      let exceeded = false;
      await session.withTransaction(async () => {
        const activeCount = await this.models.MediaAsset.countDocuments({
          listingId: input.listingId,
          ownerId: input.ownerId,
          status: { $in: ['ready', 'delete_pending'] },
        }).session(session);
        if (activeCount >= maxPhotos) {
          exceeded = true;
          return;
        }
        const currentVersion = await this.currentOrderVersion(
          input.listingId,
          input.ownerId,
          session,
        );
        const nextVersion = currentVersion + 1;
        await this.models.MediaAsset.updateMany(
          {
            listingId: input.listingId,
            ownerId: input.ownerId,
            status: { $in: ['ready', 'delete_pending'] },
          },
          { $set: { orderVersion: nextVersion } },
          { session },
        );
        const [record] = await this.models.MediaAsset.create(
          [
            {
              ...input,
              sortOrder: activeCount,
              status: 'ready',
              version: 1,
              orderVersion: nextVersion,
            },
          ],
          { session },
        );
        if (!record) throw new Error('Media asset creation failed');
        created = toStoredMediaAsset(record.toObject());
      });
      if (exceeded || !created) return { ok: false, reason: 'max_photos_exceeded' };
      return { ok: true, asset: created };
    } finally {
      await session.endSession();
    }
  }

  async reorderListingMedia(input: {
    listingId: string;
    ownerId: string;
    orderedMediaIds: string[];
    expectedVersion: number;
  }): Promise<ReorderMediaResult> {
    const session = await mongoose.startSession();
    try {
      let result: ReorderMediaResult | undefined;
      await session.withTransaction(async () => {
        const active = await this.models.MediaAsset.find({
          listingId: input.listingId,
          ownerId: input.ownerId,
          status: { $in: ['ready', 'delete_pending'] },
        })
          .session(session)
          .lean<MediaAssetDocument[]>();
        const activeIds = active.map((asset) => asset._id.toString()).sort();
        const requestedIds = [...input.orderedMediaIds].sort();
        if (
          active.length !== input.orderedMediaIds.length ||
          activeIds.some((id, index) => id !== requestedIds[index])
        ) {
          result = { ok: false, reason: 'not_found_or_forbidden' };
          return;
        }
        const currentVersion = Math.max(1, ...active.map((asset) => asset.orderVersion));
        if (currentVersion !== input.expectedVersion) {
          result = { ok: false, reason: 'version_conflict', currentVersion };
          return;
        }
        const nextVersion = currentVersion + 1;
        await this.models.MediaAsset.bulkWrite(
          input.orderedMediaIds.map((id, sortOrder) => ({
            updateOne: {
              filter: { _id: id, listingId: input.listingId, ownerId: input.ownerId },
              update: { $set: { sortOrder, orderVersion: nextVersion }, $inc: { version: 1 } },
            },
          })),
          { session },
        );
        const updated = await this.models.MediaAsset.find({
          listingId: input.listingId,
          ownerId: input.ownerId,
          status: { $in: ['ready', 'delete_pending'] },
        })
          .sort({ sortOrder: 1 })
          .session(session)
          .lean<MediaAssetDocument[]>();
        result = { ok: true, assets: updated.map(toStoredMediaAsset), orderVersion: nextVersion };
      });
      return result ?? { ok: false, reason: 'not_found_or_forbidden' };
    } finally {
      await session.endSession();
    }
  }

  async markDeletePending(
    mediaId: string,
    ownerId: string,
    listingId: string,
  ): Promise<DeleteMarkResult> {
    if (!Types.ObjectId.isValid(mediaId)) return { ok: false, reason: 'not_found_or_forbidden' };
    const deleted = await this.models.MediaAsset.findOne({
      _id: mediaId,
      ownerId,
      listingId,
      status: 'deleted',
    }).lean<MediaAssetDocument | null>();
    if (deleted) return { ok: true, asset: toStoredMediaAsset(deleted), alreadyDeleted: true };

    const record = await this.models.MediaAsset.findOneAndUpdate(
      { _id: mediaId, ownerId, listingId, status: { $in: ['ready', 'delete_pending'] } },
      { $set: { status: 'delete_pending' }, $inc: { version: 1 } },
      { new: true },
    ).lean<MediaAssetDocument | null>();
    return record
      ? { ok: true, asset: toStoredMediaAsset(record), alreadyDeleted: false }
      : { ok: false, reason: 'not_found_or_forbidden' };
  }

  async markDeleted(mediaId: string, ownerId: string) {
    const now = new Date();
    const record = await this.models.MediaAsset.findOneAndUpdate(
      { _id: mediaId, ownerId },
      {
        $set: { status: 'deleted', deletedAt: now },
        $unset: { deleteFailureReason: 1 },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<MediaAssetDocument | null>();
    if (!record) throw new Error('Media asset not found');
    return toStoredMediaAsset(record);
  }

  async markDeleteFailed(mediaId: string, ownerId: string, reason: string) {
    const record = await this.models.MediaAsset.findOneAndUpdate(
      { _id: mediaId, ownerId },
      {
        $set: { status: 'delete_pending', deleteFailureReason: reason.slice(0, 200) },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<MediaAssetDocument | null>();
    if (!record) throw new Error('Media asset not found');
    return toStoredMediaAsset(record);
  }

  private async currentOrderVersion(
    listingId: string,
    ownerId: string,
    session: mongoose.ClientSession,
  ) {
    const latest = await this.models.MediaAsset.findOne({
      listingId,
      ownerId,
      status: { $in: ['ready', 'delete_pending'] },
    })
      .sort({ orderVersion: -1 })
      .session(session)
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
