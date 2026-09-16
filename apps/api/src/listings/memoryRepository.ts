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

  async updateListingDraft(
    id: string,
    patch: Parameters<ListingRepository['updateListingDraft']>[1],
  ) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    const updated = { ...current, ...patch, updatedAt: new Date() };
    this.listings.set(id, updated);
    return updated;
  }
}
