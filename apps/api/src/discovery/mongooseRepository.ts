import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import type { PublicListingFilters } from '@rental/contracts';
import {
  InvalidDiscoveryCursorError,
  type DiscoveryRepository,
  type StoredFavorite,
  type StoredSavedSearch,
} from './repository.js';

interface FavoriteDocument {
  _id: Types.ObjectId;
  userId: string;
  listingId: string;
  createdAt: Date;
  updatedAt: Date;
}

interface SavedSearchDocument {
  _id: Types.ObjectId;
  userId: string;
  quotaSlot: number;
  name: string;
  filters: PublicListingFilters;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const favoriteSchema = new Schema<FavoriteDocument>(
  {
    userId: { type: String, required: true, index: true },
    listingId: { type: String, required: true, index: true },
  },
  { timestamps: true, collection: 'favorites' },
);
favoriteSchema.index({ userId: 1, listingId: 1 }, { unique: true });
favoriteSchema.index({ userId: 1, createdAt: -1, _id: -1 });
favoriteSchema.index({ listingId: 1, createdAt: -1 });

const savedSearchSchema = new Schema<SavedSearchDocument>(
  {
    userId: { type: String, required: true, index: true },
    quotaSlot: { type: Number, required: true, min: 0, max: 24 },
    name: { type: String, required: true, maxlength: 80 },
    filters: { type: Schema.Types.Mixed, required: true },
    version: { type: Number, required: true, min: 1 },
  },
  { timestamps: true, collection: 'savedSearches' },
);
savedSearchSchema.index({ userId: 1, updatedAt: -1, _id: -1 });
savedSearchSchema.index({ userId: 1, quotaSlot: 1 }, { unique: true });

export const getDiscoveryModels = () => ({
  Favorite:
    (mongoose.models.Favorite as Model<FavoriteDocument> | undefined) ??
    model<FavoriteDocument>('Favorite', favoriteSchema),
  SavedSearch:
    (mongoose.models.SavedSearch as Model<SavedSearchDocument> | undefined) ??
    model<SavedSearchDocument>('SavedSearch', savedSearchSchema),
});

export class MongooseDiscoveryRepository implements DiscoveryRepository {
  private readonly models = getDiscoveryModels();

  async addFavorite(userId: string, listingId: string) {
    try {
      const record = await this.models.Favorite.create({ userId, listingId });
      return toStoredFavorite(record.toObject());
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.models.Favorite.findOne({ userId, listingId }).lean<FavoriteDocument | null>();
      if (!existing) throw error;
      return toStoredFavorite(existing);
    }
  }

  async removeFavorite(userId: string, listingId: string) {
    await this.models.Favorite.deleteOne({ userId, listingId });
  }

  async listFavorites(input: { userId: string; cursor?: string; limit: number }) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const records = await this.models.Favorite.find({
      userId: input.userId,
      ...(cursor
        ? {
            $or: [
              { createdAt: { $lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } },
            ],
          }
        : {}),
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(input.limit + 1)
      .lean<FavoriteDocument[]>();
    const page = records.slice(0, input.limit);
    const last = page.at(-1);
    return {
      results: page.map(toStoredFavorite),
      ...(records.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async createSavedSearch(input: {
    userId: string;
    name: string;
    filters: PublicListingFilters;
    limit: number;
  }) {
    const effectiveLimit = Math.min(input.limit, savedSearchQuotaSlotLimit);
    for (let attempt = 0; attempt < effectiveLimit + 1; attempt += 1) {
      try {
        return await this.withRetryableTransaction(async (session) => {
          const usedSlots = await this.models.SavedSearch.find({ userId: input.userId })
            .select({ quotaSlot: 1 })
            .session(session)
            .lean<Array<Pick<SavedSearchDocument, 'quotaSlot'>>>();
          const slot = firstAvailableSlot(usedSlots.map((record) => record.quotaSlot), effectiveLimit);
          if (slot === null) return { ok: false as const, reason: 'limit_reached' as const };
          const [record] = await this.models.SavedSearch.create(
            [{
              userId: input.userId,
              quotaSlot: slot,
              name: input.name,
              filters: input.filters,
              version: 1,
            }],
            { session },
          );
          if (!record) throw new Error('Saved search creation failed');
          return { ok: true as const, savedSearch: toStoredSavedSearch(record.toObject()) };
        });
      } catch (error) {
        if (isDuplicateKeyError(error) && attempt < effectiveLimit) continue;
        if (isDuplicateKeyError(error)) return { ok: false as const, reason: 'limit_reached' as const };
        throw error;
      }
    }
    return { ok: false as const, reason: 'limit_reached' as const };
  }

  async listSavedSearches(userId: string) {
    const records = await this.models.SavedSearch.find({ userId })
      .sort({ updatedAt: -1, _id: -1 })
      .lean<SavedSearchDocument[]>();
    return records.map(toStoredSavedSearch);
  }

  async updateSavedSearch(input: {
    userId: string;
    id: string;
    expectedVersion: number;
    name?: string;
    filters?: PublicListingFilters;
  }) {
    if (!Types.ObjectId.isValid(input.id)) return { ok: false as const, reason: 'not_found' as const };
    const record = await this.models.SavedSearch.findOneAndUpdate(
      { _id: input.id, userId: input.userId, version: input.expectedVersion },
      {
        $set: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.filters !== undefined ? { filters: input.filters } : {}),
        },
        $inc: { version: 1 },
      },
      { new: true, runValidators: true },
    ).lean<SavedSearchDocument | null>();
    if (record) return { ok: true as const, savedSearch: toStoredSavedSearch(record) };
    const current = await this.models.SavedSearch.findOne({ _id: input.id, userId: input.userId })
      .select({ version: 1 })
      .lean<Pick<SavedSearchDocument, 'version'> | null>();
    if (!current) return { ok: false as const, reason: 'not_found' as const };
    return {
      ok: false as const,
      reason: 'version_conflict' as const,
      currentVersion: current.version,
    };
  }

  async deleteSavedSearch(userId: string, id: string) {
    if (!Types.ObjectId.isValid(id)) return;
    await this.models.SavedSearch.deleteOne({ _id: id, userId });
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
}

const toStoredFavorite = (record: FavoriteDocument): StoredFavorite => ({
  id: record._id.toString(),
  userId: record.userId,
  listingId: record.listingId,
  createdAt: record.createdAt,
});

const toStoredSavedSearch = (record: SavedSearchDocument): StoredSavedSearch => ({
  id: record._id.toString(),
  userId: record.userId,
  name: record.name,
  filters: record.filters,
  version: record.version,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const encodeCursor = (favorite: Pick<FavoriteDocument, '_id' | 'createdAt'>) =>
  Buffer.from(
    JSON.stringify({ v: 1, createdAt: favorite.createdAt.toISOString(), id: favorite._id.toString() }),
    'utf8',
  ).toString('base64url');

const decodeCursor = (cursor: string): { createdAt: Date; id: string } => {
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
      Types.ObjectId.isValid(parsed.id)
    ) {
      return { createdAt: new Date(parsed.createdAt), id: parsed.id };
    }
  } catch {
    throw new InvalidDiscoveryCursorError();
  }
  throw new InvalidDiscoveryCursorError();
};

const isDuplicateKeyError = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;

const savedSearchQuotaSlotLimit = 25;

const firstAvailableSlot = (usedSlots: number[], limit: number) => {
  const used = new Set(usedSlots);
  for (let slot = 0; slot < limit; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return null;
};

const isRetryableMongoError = (error: unknown) =>
  hasMongoErrorLabel(error, 'TransientTransactionError') ||
  hasMongoErrorLabel(error, 'UnknownTransactionCommitResult');

const hasMongoErrorLabel = (error: unknown, label: string) =>
  typeof error === 'object' &&
  error !== null &&
  'hasErrorLabel' in error &&
  typeof error.hasErrorLabel === 'function' &&
  error.hasErrorLabel(label);
