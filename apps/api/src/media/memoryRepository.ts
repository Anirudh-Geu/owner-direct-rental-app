import { opaqueId } from '../auth/hash.js';
import type {
  CreateMediaResult,
  DeleteMarkResult,
  DeleteIdempotencyBeginResult,
  DeleteIdempotencyStoredResult,
  MediaCreateInput,
  MediaListSnapshot,
  MediaRepository,
  ReorderMediaResult,
  StoredMediaAsset,
} from './repository.js';

export class InMemoryMediaRepository implements MediaRepository {
  private readonly assets = new Map<string, StoredMediaAsset>();
  private readonly deleteIdempotency = new Map<
    string,
    {
      key: string;
      ownerId: string;
      listingId: string;
      mediaId: string;
      requestFingerprint: string;
      status: 'in_progress' | 'retryable' | 'stored';
      leaseExpiresAt?: Date;
      lastFailureReason?: string;
      result?: DeleteIdempotencyStoredResult;
    }
  >();

  async findByProviderPublicId(provider: StoredMediaAsset['provider'], publicId: string) {
    return (
      [...this.assets.values()].find(
        (asset) => asset.provider === provider && asset.publicId === publicId,
      ) ?? null
    );
  }

  async listActiveForListing(listingId: string, ownerId: string) {
    return this.activeForListing(listingId, ownerId);
  }

  async getListingOrderVersion(listingId: string, ownerId: string) {
    return this.currentOrderVersion(listingId, ownerId);
  }

  async listActiveForListingSnapshot(
    listingId: string,
    ownerId: string,
  ): Promise<MediaListSnapshot> {
    return {
      assets: this.activeForListing(listingId, ownerId),
      orderVersion: this.currentOrderVersion(listingId, ownerId),
    };
  }

  async createCompletedAsset(
    input: MediaCreateInput,
    maxPhotos: number,
  ): Promise<CreateMediaResult> {
    const existing = await this.findByProviderPublicId(input.provider, input.publicId);
    if (existing) {
      return existing.ownerId === input.ownerId && existing.listingId === input.listingId
        ? { ok: true, asset: existing }
        : { ok: false, reason: 'provider_asset_conflict' };
    }
    const active = this.activeForListing(input.listingId, input.ownerId);
    if (active.length >= maxPhotos) return { ok: false, reason: 'max_photos_exceeded' };

    const now = new Date();
    const nextOrderVersion = this.currentOrderVersion(input.listingId, input.ownerId) + 1;
    const asset: StoredMediaAsset = {
      ...input,
      id: opaqueId(),
      sortOrder: active.length,
      status: 'ready',
      version: 1,
      orderVersion: nextOrderVersion,
      createdAt: now,
      updatedAt: now,
    };
    this.assets.set(asset.id, asset);
    for (const current of active) {
      this.assets.set(current.id, { ...current, orderVersion: nextOrderVersion });
    }
    return { ok: true, asset };
  }

  async reorderListingMedia(input: {
    listingId: string;
    ownerId: string;
    orderedMediaIds: string[];
    expectedVersion: number;
  }): Promise<ReorderMediaResult> {
    const active = this.activeForListing(input.listingId, input.ownerId);
    const activeIds = active.map((asset) => asset.id).sort();
    const requestedIds = [...input.orderedMediaIds].sort();
    const currentVersion = this.currentOrderVersion(input.listingId, input.ownerId);
    if (currentVersion !== input.expectedVersion) {
      return { ok: false, reason: 'version_conflict', currentVersion };
    }
    if (
      active.length !== input.orderedMediaIds.length ||
      activeIds.some((id, index) => id !== requestedIds[index])
    ) {
      return { ok: false, reason: 'not_found_or_forbidden' };
    }

    const nextVersion = currentVersion + 1;
    const now = new Date();
    const reordered = input.orderedMediaIds.map((id, sortOrder) => {
      const current = this.assets.get(id)!;
      const updated = {
        ...current,
        sortOrder,
        version: current.version + 1,
        orderVersion: nextVersion,
        updatedAt: now,
      };
      this.assets.set(id, updated);
      return updated;
    });
    return { ok: true, assets: reordered, orderVersion: nextVersion };
  }

  async markDeletePending(
    mediaId: string,
    ownerId: string,
    listingId: string,
  ): Promise<DeleteMarkResult> {
    const current = this.assets.get(mediaId);
    if (!current || current.ownerId !== ownerId || current.listingId !== listingId) {
      return { ok: false, reason: 'not_found_or_forbidden' };
    }
    if (current.status === 'deleted') return { ok: true, asset: current, alreadyDeleted: true };
    if (current.status === 'delete_pending') {
      return { ok: true, asset: current, alreadyDeleted: false };
    }

    const updated = {
      ...current,
      status: 'delete_pending' as const,
      version: current.version + 1,
      updatedAt: new Date(),
    };
    this.assets.set(mediaId, updated);
    return { ok: true, asset: updated, alreadyDeleted: false };
  }

  async markDeleted(mediaId: string, ownerId: string, listingId: string) {
    const current = this.assets.get(mediaId);
    if (!current || current.ownerId !== ownerId || current.listingId !== listingId) {
      throw new Error('Media asset not found');
    }
    if (current.status === 'deleted') return current;
    const now = new Date();
    const nextOrderVersion = this.currentOrderVersion(listingId, ownerId) + 1;
    const { deleteFailureReason, ...withoutFailure } = current;
    void deleteFailureReason;
    const updated = {
      ...withoutFailure,
      status: 'deleted' as const,
      version: current.version + 1,
      orderVersion: nextOrderVersion,
      updatedAt: now,
      deletedAt: now,
    };
    this.assets.set(mediaId, updated);
    this.compactActiveOrder(listingId, ownerId, nextOrderVersion, now);
    return updated;
  }

  async markDeleteFailed(mediaId: string, ownerId: string, reason: string) {
    const current = this.assets.get(mediaId);
    if (!current || current.ownerId !== ownerId || current.status !== 'delete_pending') {
      return null;
    }
    const updated = {
      ...current,
      version: current.version + 1,
      updatedAt: new Date(),
      deleteFailureReason: reason.slice(0, 200),
    };
    this.assets.set(mediaId, updated);
    return updated;
  }

  async finalizeDeletedMedia(input: {
    mediaId: string;
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    result: DeleteIdempotencyStoredResult;
  }) {
    const deleted = await this.markDeleted(input.mediaId, input.ownerId, input.listingId);
    await this.finishDeleteIdempotency({
      key: input.idempotencyKey,
      ownerId: input.ownerId,
      result: input.result,
    });
    return deleted;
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
    const existing = this.deleteIdempotency.get(input.key);
    if (existing) {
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
      if (
        existing.status === 'retryable' ||
        (existing.leaseExpiresAt && existing.leaseExpiresAt <= input.now)
      ) {
        const { lastFailureReason, ...withoutFailure } = existing;
        void lastFailureReason;
        this.deleteIdempotency.set(input.key, {
          ...withoutFailure,
          status: 'in_progress',
          leaseExpiresAt: input.leaseExpiresAt,
        });
        return { action: 'start' };
      }
      return { action: 'in_progress' };
    }
    this.deleteIdempotency.set(input.key, {
      key: input.key,
      ownerId: input.ownerId,
      listingId: input.listingId,
      mediaId: input.mediaId,
      requestFingerprint: input.requestFingerprint,
      status: 'in_progress',
      leaseExpiresAt: input.leaseExpiresAt,
    });
    return { action: 'start' };
  }

  async finishDeleteIdempotency(input: {
    key: string;
    ownerId: string;
    result: DeleteIdempotencyStoredResult;
  }) {
    const existing = this.deleteIdempotency.get(input.key);
    if (!existing || existing.ownerId !== input.ownerId) {
      throw new Error('Idempotency record not found');
    }
    const { leaseExpiresAt, lastFailureReason, ...withoutLease } = existing;
    void leaseExpiresAt;
    void lastFailureReason;
    this.deleteIdempotency.set(input.key, {
      ...withoutLease,
      status: 'stored',
      result: input.result,
    });
  }

  async releaseDeleteIdempotency(input: { key: string; ownerId: string; reason: string }) {
    const existing = this.deleteIdempotency.get(input.key);
    if (!existing || existing.ownerId !== input.ownerId || existing.status !== 'in_progress') {
      return;
    }
    this.deleteIdempotency.set(input.key, {
      ...existing,
      status: 'retryable',
      leaseExpiresAt: new Date(0),
      lastFailureReason: input.reason.slice(0, 200),
    });
  }

  private activeForListing(listingId: string, ownerId: string) {
    return [...this.assets.values()]
      .filter(
        (asset) =>
          asset.listingId === listingId &&
          asset.ownerId === ownerId &&
          (asset.status === 'ready' || asset.status === 'delete_pending'),
      )
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
  }

  private currentOrderVersion(listingId: string, ownerId: string) {
    return Math.max(
      1,
      ...[...this.assets.values()]
        .filter((asset) => asset.listingId === listingId && asset.ownerId === ownerId)
        .map((asset) => asset.orderVersion),
    );
  }

  private compactActiveOrder(listingId: string, ownerId: string, orderVersion: number, now: Date) {
    for (const [sortOrder, asset] of this.activeForListing(listingId, ownerId).entries()) {
      this.assets.set(asset.id, {
        ...asset,
        sortOrder,
        orderVersion,
        updatedAt: now,
      });
    }
  }
}
