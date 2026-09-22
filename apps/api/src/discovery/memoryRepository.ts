import { opaqueId } from '../auth/hash.js';
import {
  InvalidDiscoveryCursorError,
  type DiscoveryRepository,
  type StoredFavorite,
  type StoredSavedSearch,
} from './repository.js';

export class InMemoryDiscoveryRepository implements DiscoveryRepository {
  private readonly favorites = new Map<string, StoredFavorite>();
  private readonly savedSearches = new Map<string, StoredSavedSearch>();

  async addFavorite(userId: string, listingId: string) {
    const key = favoriteKey(userId, listingId);
    const existing = this.favorites.get(key);
    if (existing) return existing;
    const now = new Date();
    const favorite = { id: opaqueId(), userId, listingId, createdAt: now };
    this.favorites.set(key, favorite);
    return favorite;
  }

  async removeFavorite(userId: string, listingId: string) {
    this.favorites.delete(favoriteKey(userId, listingId));
  }

  async listFavorites(input: { userId: string; cursor?: string; limit: number }) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const sorted = [...this.favorites.values()]
      .filter((favorite) => favorite.userId === input.userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    const page = cursor
      ? sorted.filter(
          (favorite) =>
            favorite.createdAt.toISOString() < cursor.createdAt ||
            (favorite.createdAt.toISOString() === cursor.createdAt && favorite.id < cursor.id),
        )
      : sorted;
    const limited = page.slice(0, input.limit);
    const last = limited.at(-1);
    return {
      results: limited,
      ...(page.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async createSavedSearch(input: {
    userId: string;
    name: string;
    filters: StoredSavedSearch['filters'];
    limit: number;
  }) {
    const count = [...this.savedSearches.values()].filter(
      (savedSearch) => savedSearch.userId === input.userId,
    ).length;
    if (count >= input.limit) return { ok: false as const, reason: 'limit_reached' as const };
    const now = new Date();
    const savedSearch = {
      id: opaqueId(),
      userId: input.userId,
      name: input.name,
      filters: input.filters,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.savedSearches.set(savedSearch.id, savedSearch);
    return { ok: true as const, savedSearch };
  }

  async listSavedSearches(userId: string) {
    return [...this.savedSearches.values()]
      .filter((savedSearch) => savedSearch.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id.localeCompare(a.id));
  }

  async updateSavedSearch(input: {
    userId: string;
    id: string;
    expectedVersion: number;
    name?: string;
    filters?: StoredSavedSearch['filters'];
  }) {
    const current = this.savedSearches.get(input.id);
    if (!current || current.userId !== input.userId) return { ok: false as const, reason: 'not_found' as const };
    if (current.version !== input.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }
    const updated = {
      ...current,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.filters !== undefined ? { filters: input.filters } : {}),
      version: current.version + 1,
      updatedAt: new Date(),
    };
    this.savedSearches.set(input.id, updated);
    return { ok: true as const, savedSearch: updated };
  }

  async deleteSavedSearch(userId: string, id: string) {
    const current = this.savedSearches.get(id);
    if (current?.userId === userId) this.savedSearches.delete(id);
  }
}

const favoriteKey = (userId: string, listingId: string) => `${userId}:${listingId}`;

const encodeCursor = (favorite: StoredFavorite) =>
  Buffer.from(
    JSON.stringify({ v: 1, createdAt: favorite.createdAt.toISOString(), id: favorite.id }),
    'utf8',
  ).toString('base64url');

const decodeCursor = (cursor: string): { createdAt: string; id: string } => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      createdAt?: unknown;
      id?: unknown;
    };
    if (
      parsed.v === 1 &&
      typeof parsed.createdAt === 'string' &&
      Number.isFinite(Date.parse(parsed.createdAt)) &&
      typeof parsed.id === 'string' &&
      /^[A-Za-z0-9._:-]+$/.test(parsed.id)
    ) {
      return { createdAt: parsed.createdAt, id: parsed.id };
    }
  } catch {
    throw new InvalidDiscoveryCursorError();
  }
  throw new InvalidDiscoveryCursorError();
};
