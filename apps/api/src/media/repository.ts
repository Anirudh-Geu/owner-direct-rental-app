import type {
  ErrorCode,
  GuidedPhotoLabel,
  ListingPhotoFormat,
  ListingPhotoMimeType,
  MediaAssetStatus,
  MediaProviderName,
} from '@rental/contracts';

export interface StoredMediaAsset {
  id: string;
  listingId: string;
  ownerId: string;
  provider: MediaProviderName;
  providerAssetId: string;
  publicId: string;
  resourceType: 'image';
  format: ListingPhotoFormat;
  mimeType: ListingPhotoMimeType;
  bytes: number;
  width: number;
  height: number;
  guidedLabel?: GuidedPhotoLabel;
  sortOrder: number;
  status: MediaAssetStatus;
  version: number;
  orderVersion: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
  deleteFailureReason?: string;
}

export type MediaCreateInput = Omit<
  StoredMediaAsset,
  'id' | 'sortOrder' | 'status' | 'version' | 'orderVersion' | 'createdAt' | 'updatedAt'
>;

export type CreateMediaResult =
  | { ok: true; asset: StoredMediaAsset }
  | { ok: false; reason: 'max_photos_exceeded' | 'provider_asset_conflict' | 'invalid_state' };

export type ReorderMediaResult =
  | { ok: true; assets: StoredMediaAsset[]; orderVersion: number }
  | {
      ok: false;
      reason: 'not_found_or_forbidden' | 'version_conflict' | 'invalid_state';
      currentVersion?: number;
    };

export interface MediaListSnapshot {
  assets: StoredMediaAsset[];
  orderVersion: number;
}

export type DeleteMarkResult =
  | { ok: true; asset: StoredMediaAsset; alreadyDeleted: boolean }
  | { ok: false; reason: 'not_found_or_forbidden' | 'invalid_state' };

export interface DeleteIdempotencyStoredResult {
  status: number;
  ok: boolean;
  data?: { removed: true };
  error?: { code: ErrorCode; message: string; details?: unknown };
}

export type DeleteIdempotencyBeginResult =
  | { action: 'start' }
  | { action: 'replay'; result: DeleteIdempotencyStoredResult }
  | { action: 'conflict' }
  | { action: 'in_progress' };

export interface MediaRepository {
  findByProviderPublicId(
    provider: MediaProviderName,
    publicId: string,
  ): Promise<StoredMediaAsset | null>;
  listActiveForListing(listingId: string, ownerId: string): Promise<StoredMediaAsset[]>;
  getListingOrderVersion(listingId: string, ownerId: string): Promise<number>;
  listActiveForListingSnapshot(listingId: string, ownerId: string): Promise<MediaListSnapshot>;
  createCompletedAsset(input: MediaCreateInput, maxPhotos: number): Promise<CreateMediaResult>;
  reorderListingMedia(input: {
    listingId: string;
    ownerId: string;
    orderedMediaIds: string[];
    expectedVersion: number;
  }): Promise<ReorderMediaResult>;
  markDeletePending(mediaId: string, ownerId: string, listingId: string): Promise<DeleteMarkResult>;
  markDeleted(mediaId: string, ownerId: string, listingId: string): Promise<StoredMediaAsset>;
  finalizeDeletedMedia(input: {
    mediaId: string;
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    result: DeleteIdempotencyStoredResult;
  }): Promise<StoredMediaAsset>;
  markDeleteFailed(
    mediaId: string,
    ownerId: string,
    reason: string,
  ): Promise<StoredMediaAsset | null>;
  beginDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    listingId: string;
    mediaId: string;
    requestFingerprint: string;
    now: Date;
    leaseExpiresAt: Date;
  }): Promise<DeleteIdempotencyBeginResult>;
  finishDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    result: DeleteIdempotencyStoredResult;
  }): Promise<void>;
  releaseDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    reason: string;
  }): Promise<void>;
}

export const activeMediaStatuses = ['ready', 'delete_pending'] as const;

export class MediaListingStateConflictError extends Error {
  constructor() {
    super('Listing media can only be changed on drafts');
    this.name = 'MediaListingStateConflictError';
  }
}
