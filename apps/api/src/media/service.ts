import { createHash, randomUUID } from 'node:crypto';
import type {
  DeleteListingMediaRequest,
  CompleteListingPhotoUploadRequest,
  MediaProvider,
  OwnerMediaDto,
  ReorderListingMediaRequest,
  SignedListingPhotoUploadRequest,
} from '@rental/contracts';
import { approvedListingPhotoMimeTypes } from '@rental/contracts';
import type { Environment } from '@rental/config';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { ListingRepository, StoredListing } from '../listings/repository.js';
import {
  MediaListingStateConflictError,
  type MediaRepository,
  type StoredMediaAsset,
} from './repository.js';

export class MediaService {
  constructor(
    private readonly env: Environment,
    private readonly listings: ListingRepository,
    private readonly media: MediaRepository,
    private readonly provider: MediaProvider,
  ) {}

  async createSignedUpload(
    user: AuthenticatedUser,
    listingId: string,
    input: SignedListingPhotoUploadRequest,
    uploadBaseUrl?: string,
  ) {
    const listing = await this.requireOwnedDraft(user, listingId);
    this.assertAllowedPhoto(input.mimeType, input.sizeBytes);
    const publicId = this.publicIdForListing(listing.id);
    return this.provider.createSignedPhotoUpload({
      publicId,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      ...(uploadBaseUrl ? { uploadBaseUrl } : {}),
    });
  }

  async completeUpload(
    user: AuthenticatedUser,
    listingId: string,
    input: CompleteListingPhotoUploadRequest,
  ) {
    const listing = await this.requireOwnedDraft(user, listingId);
    this.assertSignedUploadStillValid(listing.id, input);
    if (!this.provider.verifyUploadResponse(input)) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Upload response signature is invalid');
    }

    const inspected = await this.inspectAndValidateRemote(input);
    const existing = await this.media.findByProviderPublicId(
      inspected.provider,
      inspected.publicId,
    );
    if (existing) {
      if (existing.ownerId === user.id && existing.listingId === listing.id) {
        return this.toOwnerMediaDto(existing);
      }
      throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded asset is already attached');
    }

    const result = await this.media.createCompletedAsset(
      {
        listingId: listing.id,
        ownerId: user.id,
        provider: inspected.provider,
        providerAssetId: inspected.providerAssetId,
        publicId: inspected.publicId,
        resourceType: 'image',
        format: inspected.format,
        mimeType: inspected.mimeType,
        bytes: inspected.bytes,
        width: inspected.width,
        height: inspected.height,
        ...(input.guidedLabel ? { guidedLabel: input.guidedLabel } : {}),
      },
      this.env.MEDIA_MAX_PHOTOS_PER_LISTING,
    );
    if (!result.ok) {
      if (result.reason === 'invalid_state') {
        throw new AppError(409, 'STATE_CONFLICT', 'Listing media can only be changed on drafts');
      }
      if (result.reason === 'provider_asset_conflict') {
        throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded asset is already attached');
      }
      throw new AppError(400, 'UPLOAD_REJECTED', 'Maximum photos per listing exceeded');
    }
    return this.toOwnerMediaDto(result.asset);
  }

  async listOwnedMedia(user: AuthenticatedUser, listingId: string) {
    const listing = await this.requireOwnedDraft(user, listingId);
    const { assets, orderVersion } = await this.media.listActiveForListingSnapshot(
      listing.id,
      user.id,
    );
    return {
      results: assets.map((asset) => this.toOwnerMediaDto(asset)),
      orderVersion,
    };
  }

  async reorderMedia(
    user: AuthenticatedUser,
    listingId: string,
    input: ReorderListingMediaRequest,
  ) {
    const listing = await this.requireOwnedDraft(user, listingId);
    const result = await this.media.reorderListingMedia({
      listingId: listing.id,
      ownerId: user.id,
      orderedMediaIds: input.orderedMediaIds,
      expectedVersion: input.version,
    });
    if (!result.ok) {
      if (result.reason === 'invalid_state') {
        throw new AppError(409, 'STATE_CONFLICT', 'Listing media can only be changed on drafts');
      }
      if (result.reason === 'version_conflict') {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'Listing media order has changed since this version was loaded',
          {
            ...(result.currentVersion !== undefined
              ? { expectedVersion: result.currentVersion }
              : {}),
            receivedVersion: input.version,
          },
        );
      }
      throw new AppError(404, 'NOT_FOUND', 'Media was not found');
    }
    return {
      results: result.assets.map((asset) => this.toOwnerMediaDto(asset)),
      orderVersion: result.orderVersion,
    };
  }

  async deleteMedia(
    user: AuthenticatedUser,
    listingId: string,
    mediaId: string,
    input: DeleteListingMediaRequest,
    idempotencyKey: string,
  ) {
    const listing = await this.requireOwnedDraft(user, listingId);
    const fingerprint = deleteRequestFingerprint({
      ownerId: user.id,
      listingId: listing.id,
      mediaId,
      body: input,
    });
    const now = new Date();
    const idempotency = await this.media.beginDeleteIdempotency({
      key: idempotencyKey,
      ownerId: user.id,
      listingId: listing.id,
      mediaId,
      requestFingerprint: fingerprint,
      now,
      leaseExpiresAt: new Date(now.getTime() + deleteIdempotencyLeaseMs),
    });
    if (idempotency.action === 'conflict') {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used for a different media deletion request',
      );
    }
    if (idempotency.action === 'in_progress') {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'A media deletion with this Idempotency-Key is already in progress',
      );
    }
    if (idempotency.action === 'replay') {
      if (idempotency.result.ok && idempotency.result.data) return idempotency.result.data;
      const stored = idempotency.result.error;
      throw new AppError(
        idempotency.result.status,
        stored?.code ?? 'INTERNAL_ERROR',
        stored?.message ?? 'Stored idempotent media deletion failed',
        stored?.details,
      );
    }

    const storeAndThrow = async (error: AppError): Promise<never> => {
      try {
        await this.media.finishDeleteIdempotency({
          key: idempotencyKey,
          ownerId: user.id,
          result: errorResult(error),
        });
      } catch {
        await this.releaseDeleteKey(idempotencyKey, user.id, 'Failed to store delete error result');
      }
      throw error;
    };

    const pending = await this.media.markDeletePending(mediaId, user.id, listing.id);
    if (!pending.ok) {
      if (pending.reason === 'invalid_state') {
        return storeAndThrow(
          new AppError(409, 'STATE_CONFLICT', 'Listing media can only be changed on drafts'),
        );
      }
      return storeAndThrow(new AppError(404, 'NOT_FOUND', 'Media was not found'));
    }
    if (pending.alreadyDeleted) {
      const result = { removed: true as const };
      try {
        await this.media.finishDeleteIdempotency({
          key: idempotencyKey,
          ownerId: user.id,
          result: { status: 200, ok: true, data: result },
        });
      } catch {
        await this.releaseDeleteKey(
          idempotencyKey,
          user.id,
          'Failed to store already-deleted result',
        );
        throw new AppError(
          503,
          'UPLOAD_REJECTED',
          'Media deletion finalization is temporarily unavailable',
        );
      }
      return result;
    }

    try {
      await this.provider.deletePhoto(pending.asset.publicId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Provider deletion failed';
      await this.media.markDeleteFailed(mediaId, user.id, message);
      await this.releaseDeleteKey(idempotencyKey, user.id, message);
      throw new AppError(
        503,
        'UPLOAD_REJECTED',
        'Media deletion is pending because the provider is temporarily unavailable',
      );
    }

    const result = { removed: true as const };
    try {
      await this.media.finalizeDeletedMedia({
        mediaId,
        ownerId: user.id,
        listingId: listing.id,
        idempotencyKey,
        result: { status: 200, ok: true, data: result },
      });
    } catch (error) {
      if (error instanceof MediaListingStateConflictError) {
        await this.releaseDeleteKey(
          idempotencyKey,
          user.id,
          'Listing left draft state before media deletion finalization',
        );
        throw new AppError(409, 'STATE_CONFLICT', 'Listing media can only be changed on drafts');
      }
      await this.releaseDeleteKey(
        idempotencyKey,
        user.id,
        'Failed to finalize media deletion after provider deletion',
      );
      throw new AppError(
        503,
        'UPLOAD_REJECTED',
        'Media deletion finalization is temporarily unavailable',
      );
    }
    return result;
  }

  private async releaseDeleteKey(idempotencyKey: string, ownerId: string, reason: string) {
    try {
      await this.media.releaseDeleteIdempotency({ key: idempotencyKey, ownerId, reason });
    } catch {
      // Lease expiry makes the delete recoverable even if this retry marker cannot be stored.
    }
  }

  private async requireOwnedDraft(user: AuthenticatedUser, listingId: string) {
    const listing = await this.listings.findListingById(listingId);
    if (!listing || listing.ownerId !== user.id) {
      throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    }
    if (listing.status !== 'draft') {
      throw new AppError(409, 'STATE_CONFLICT', 'Listing media can only be changed on drafts');
    }
    return listing;
  }

  private assertAllowedPhoto(mimeType: string, sizeBytes: number) {
    if (!approvedListingPhotoMimeTypes.includes(mimeType as never)) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Only approved raster listing photos are allowed');
    }
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > this.env.MEDIA_MAX_BYTES) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Photo size is outside the allowed limit');
    }
  }

  private assertSignedUploadStillValid(
    listingId: string,
    input: CompleteListingPhotoUploadRequest,
  ) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      input.signedUploadTimestamp > nowSeconds ||
      nowSeconds - input.signedUploadTimestamp > this.env.CLOUDINARY_SIGNATURE_TTL_SECONDS
    ) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload has expired');
    }
    if (
      !this.provider.verifySignedUploadParams({
        publicId: input.publicId,
        timestamp: input.signedUploadTimestamp,
        signature: input.signedUploadSignature,
      })
    ) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload parameters are invalid');
    }
    if (!input.publicId.startsWith(`${this.publicIdPrefixForListing(listingId)}/`)) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded asset is outside the allowed folder');
    }
  }

  private async inspectAndValidateRemote(input: CompleteListingPhotoUploadRequest) {
    const inspected = await this.provider.inspectPhoto(input.publicId);
    if (
      inspected.publicId !== input.publicId ||
      inspected.resourceType !== 'image' ||
      inspected.format !== input.format ||
      inspected.mimeType !== input.mimeType ||
      inspected.bytes !== input.bytes ||
      inspected.width !== input.width ||
      inspected.height !== input.height
    ) {
      throw new AppError(
        400,
        'UPLOAD_REJECTED',
        'Uploaded asset metadata did not match provider inspection',
      );
    }
    this.assertAllowedPhoto(inspected.mimeType, inspected.bytes);
    if (inspected.width <= 0 || inspected.height <= 0) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded photo dimensions are invalid');
    }
    return inspected;
  }

  private publicIdForListing(listingId: StoredListing['id']) {
    return `${this.publicIdPrefixForListing(listingId)}/${randomUUID()}`;
  }

  private publicIdPrefixForListing(listingId: StoredListing['id']) {
    return `${normalizeFolder(this.env.CLOUDINARY_UPLOAD_FOLDER)}/listing-photos/${listingId}`;
  }

  private toOwnerMediaDto(asset: StoredMediaAsset): OwnerMediaDto {
    return {
      id: asset.id,
      listingId: asset.listingId,
      ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
      sortOrder: asset.sortOrder,
      status: asset.status,
      mimeType: asset.mimeType,
      format: asset.format,
      bytes: asset.bytes,
      width: asset.width,
      height: asset.height,
      urls: this.provider.buildDeliveryUrls(asset.publicId),
      version: asset.version,
      createdAt: asset.createdAt.toISOString(),
      updatedAt: asset.updatedAt.toISOString(),
    };
  }
}

const deleteRequestFingerprint = (input: {
  ownerId: string;
  listingId: string;
  mediaId: string;
  body: DeleteListingMediaRequest;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'DELETE',
        ownerId: input.ownerId,
        listingId: input.listingId,
        mediaId: input.mediaId,
        body: input.body,
      }),
    )
    .digest('hex');

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

const errorResult = (error: AppError) => ({
  status: error.status,
  ok: false as const,
  error: {
    code: error.code,
    message: error.message,
    ...(error.details === undefined ? {} : { details: error.details }),
  },
});

const deleteIdempotencyLeaseMs = 5 * 60 * 1000;

const normalizeFolder = (folder: string) =>
  folder
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^A-Za-z0-9/_-]/g, '-')
    .replace(/\/+/g, '/');
