import { opaqueId } from '../auth/hash.js';
import type {
  CreateMediaResult,
  DeleteMarkResult,
  MediaCreateInput,
  MediaRepository,
  ReorderMediaResult,
  StoredMediaAsset,
} from './repository.js';

export class InMemoryMediaRepository implements MediaRepository {
  private readonly assets = new Map<string, StoredMediaAsset>();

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

  async createCompletedAsset(
    input: MediaCreateInput,
    maxPhotos: number,
  ): Promise<CreateMediaResult> {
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
    if (
      active.length !== input.orderedMediaIds.length ||
      activeIds.some((id, index) => id !== requestedIds[index])
    ) {
      return { ok: false, reason: 'not_found_or_forbidden' };
    }

    const currentVersion = this.currentOrderVersion(input.listingId, input.ownerId);
    if (currentVersion !== input.expectedVersion) {
      return { ok: false, reason: 'version_conflict', currentVersion };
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

  async markDeleted(mediaId: string, ownerId: string) {
    const current = this.assets.get(mediaId);
    if (!current || current.ownerId !== ownerId) throw new Error('Media asset not found');
    const now = new Date();
    const { deleteFailureReason, ...withoutFailure } = current;
    void deleteFailureReason;
    const updated = {
      ...withoutFailure,
      status: 'deleted' as const,
      version: current.version + 1,
      updatedAt: now,
      deletedAt: now,
    };
    this.assets.set(mediaId, updated);
    return updated;
  }

  async markDeleteFailed(mediaId: string, ownerId: string, reason: string) {
    const current = this.assets.get(mediaId);
    if (!current || current.ownerId !== ownerId) throw new Error('Media asset not found');
    const updated = {
      ...current,
      status: 'delete_pending' as const,
      version: current.version + 1,
      updatedAt: new Date(),
      deleteFailureReason: reason.slice(0, 200),
    };
    this.assets.set(mediaId, updated);
    return updated;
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
      ...this.activeForListing(listingId, ownerId).map((asset) => asset.orderVersion),
    );
  }
}
