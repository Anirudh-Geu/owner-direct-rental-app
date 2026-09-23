import type { PublicListingFilters, SavedSearchDto } from '@rental/contracts';

export interface StoredFavorite {
  id: string;
  userId: string;
  listingId: string;
  createdAt: Date;
}

export interface StoredSavedSearch {
  id: string;
  userId: string;
  name: string;
  filters: PublicListingFilters;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export class InvalidDiscoveryCursorError extends Error {
  constructor() {
    super('Discovery cursor is invalid');
    this.name = 'InvalidDiscoveryCursorError';
  }
}

export type SavedSearchUpdateResult =
  | { ok: true; savedSearch: StoredSavedSearch }
  | { ok: false; reason: 'not_found' | 'version_conflict'; currentVersion?: number };

export type SavedSearchCreateResult =
  | { ok: true; savedSearch: StoredSavedSearch }
  | { ok: false; reason: 'limit_reached' };

export interface DiscoveryRepository {
  addFavorite(userId: string, listingId: string): Promise<StoredFavorite>;
  removeFavorite(userId: string, listingId: string): Promise<void>;
  listFavorites(input: {
    userId: string;
    cursor?: string;
    limit: number;
  }): Promise<{ results: StoredFavorite[]; nextCursor?: string }>;
  createSavedSearch(input: {
    userId: string;
    name: string;
    filters: PublicListingFilters;
    limit: number;
  }): Promise<SavedSearchCreateResult>;
  listSavedSearches(userId: string): Promise<StoredSavedSearch[]>;
  updateSavedSearch(input: {
    userId: string;
    id: string;
    expectedVersion: number;
    name?: string;
    filters?: PublicListingFilters;
  }): Promise<SavedSearchUpdateResult>;
  deleteSavedSearch(userId: string, id: string): Promise<void>;
}

export const toSavedSearchDto = (savedSearch: StoredSavedSearch): SavedSearchDto => ({
  id: savedSearch.id,
  name: savedSearch.name,
  filters: savedSearch.filters,
  version: savedSearch.version,
  createdAt: savedSearch.createdAt.toISOString(),
  updatedAt: savedSearch.updatedAt.toISOString(),
});
