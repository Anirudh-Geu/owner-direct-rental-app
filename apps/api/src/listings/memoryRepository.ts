import { opaqueId } from '../auth/hash.js';
import type { ListingRepository, StoredListing } from './repository.js';

export class InMemoryListingRepository implements ListingRepository {
  private readonly listings = new Map<string, StoredListing>();

  async createListing(input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    const listing = { ...input, id: opaqueId(), createdAt: now, updatedAt: now };
    this.listings.set(listing.id, listing);
    return listing;
  }

  async findListingById(id: string) {
    return this.listings.get(id) ?? null;
  }

  async findListingByCreateIdempotencyKey(ownerId: string, key: string) {
    return (
      [...this.listings.values()].find(
        (listing) => listing.ownerId === ownerId && listing.createIdempotencyKey === key,
      ) ?? null
    );
  }

  async listListingsForOwner(ownerId: string) {
    return [...this.listings.values()]
      .filter((listing) => listing.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async updateListingDraft(input: Parameters<ListingRepository['updateListingDraft']>[0]) {
    const current = this.listings.get(input.id);
    if (!current || current.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (current.status !== 'draft') {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: current.status,
      };
    }
    if (current.version !== input.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }

    const updated = {
      ...current,
      category: input.category,
      draft: input.draft,
      version: current.version + 1,
      updatedAt: new Date(),
    };
    this.listings.set(input.id, updated);
    return { ok: true as const, listing: updated };
  }

  setListingStatusForTest(id: string, status: StoredListing['status']) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    this.listings.set(id, { ...current, status });
  }
}
