import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getListingModels, MongooseListingRepository } from '../listings/mongooseRepository.js';
import { getDiscoveryModels, MongooseDiscoveryRepository } from './mongooseRepository.js';

let replSet: MongoMemoryReplSet | undefined;

describe('Phase 4 Mongo discovery repositories', () => {
  beforeAll(async () => {
    const dbPath = join(process.cwd(), '.mongo-memory', `discovery-${process.pid}`);
    const binaryPath = join(process.cwd(), '.mongo-memory-binaries');
    process.env.MONGOMS_DOWNLOAD_DIR = binaryPath;
    await mkdir(dbPath, { recursive: true });
    await mkdir(binaryPath, { recursive: true });
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1 },
      instanceOpts: [{ dbPath }],
    });
    await mongoose.connect(replSet.getUri('phase4-discovery'));
    const listingModels = getListingModels();
    const discoveryModels = getDiscoveryModels();
    await Promise.all([
      listingModels.Property.syncIndexes(),
      discoveryModels.Favorite.syncIndexes(),
      discoveryModels.SavedSearch.syncIndexes(),
    ]);
  }, 360_000);

  beforeEach(async () => {
    const collections = await mongoose.connection.db?.collections();
    await Promise.all((collections ?? []).map((collection) => collection.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet?.stop();
  });

  it('queries only live public listings with Mongo filters and approximate map coordinates', async () => {
    const models = getListingModels();
    const liveId = new Types.ObjectId();
    await models.Property.create([
      propertyDocument(liveId, 'live', 'Mongo public flat', 16000),
      propertyDocument(new Types.ObjectId(), 'manual_review', 'Hidden review flat', 12000),
    ]);
    const repository = new MongooseListingRepository();

    const search = await repository.listPublicListings({
      q: 'public',
      city: 'Dehradun',
      maxRent: 20000,
      zeroBrokerageOnly: true,
      sort: 'relevance',
      limit: 10,
    });
    const map = await repository.listPublicMapListings({
      north: 31,
      south: 30,
      east: 78,
      west: 77,
      limit: 20,
    });

    expect(search.results.map((listing) => listing.id)).toEqual([liveId.toString()]);
    expect(map.map((listing) => listing.id)).toEqual([liveId.toString()]);
  });

  it('keeps favorite uniqueness concurrency-safe and saved-search updates versioned', async () => {
    const repository = new MongooseDiscoveryRepository();
    const listingId = new Types.ObjectId().toString();

    const [first, second] = await Promise.all([
      repository.addFavorite('user-1', listingId),
      repository.addFavorite('user-1', listingId),
    ]);
    const listed = await repository.listFavorites({ userId: 'user-1', limit: 20 });
    const created = await repository.createSavedSearch({
      userId: 'user-1',
      name: 'Mongo search',
      filters: { city: 'Dehradun' },
      limit: 25,
    });
    expect(created.ok).toBe(true);
    const savedSearch = created.ok ? created.savedSearch : undefined;
    if (!savedSearch) throw new Error('saved search missing');
    const updated = await repository.updateSavedSearch({
      userId: 'user-1',
      id: savedSearch.id,
      expectedVersion: 1,
      name: 'Updated Mongo search',
    });
    const stale = await repository.updateSavedSearch({
      userId: 'user-1',
      id: savedSearch.id,
      expectedVersion: 1,
      name: 'Stale Mongo search',
    });

    expect(first.id).toBe(second.id);
    expect(listed.results).toHaveLength(1);
    expect(updated.ok && updated.savedSearch.version).toBe(2);
    expect(stale).toMatchObject({ ok: false, reason: 'version_conflict', currentVersion: 2 });
  });

  it('enforces the saved-search limit under concurrent Mongo creates and frees capacity on deletion', async () => {
    const repository = new MongooseDiscoveryRepository();
    const userId = 'limit-user';
    for (let index = 0; index < 24; index += 1) {
      const created = await repository.createSavedSearch({
        userId,
        name: `Existing ${index}`,
        filters: { city: 'Dehradun', maxRent: 20_000 + index },
        limit: 25,
      });
      expect(created.ok).toBe(true);
    }

    const [first, second] = await Promise.all([
      repository.createSavedSearch({
        userId,
        name: 'Concurrent A',
        filters: { city: 'Dehradun', locality: 'A' },
        limit: 25,
      }),
      repository.createSavedSearch({
        userId,
        name: 'Concurrent B',
        filters: { city: 'Dehradun', locality: 'B' },
        limit: 25,
      }),
    ]);
    const results = [first, second];
    const successes = results.filter((result) => result.ok);
    const failures = results.filter((result) => !result.ok);
    const count = await getDiscoveryModels().SavedSearch.countDocuments({ userId });
    const otherUser = await repository.createSavedSearch({
      userId: 'other-limit-user',
      name: 'Other user search',
      filters: { city: 'Delhi' },
      limit: 25,
    });

    expect(successes).toHaveLength(1);
    expect(failures).toEqual([{ ok: false, reason: 'limit_reached' }]);
    expect(count).toBe(25);
    expect(otherUser.ok).toBe(true);

    const savedSearches = await repository.listSavedSearches(userId);
    await repository.deleteSavedSearch(userId, savedSearches[0]!.id);
    const afterDelete = await repository.createSavedSearch({
      userId,
      name: 'After delete',
      filters: { city: 'Mumbai' },
      limit: 25,
    });
    const finalCount = await getDiscoveryModels().SavedSearch.countDocuments({ userId });

    expect(afterDelete.ok).toBe(true);
    expect(finalCount).toBe(25);
  });

  it('defines required Mongo indexes for public discovery, favorites and saved searches', () => {
    const propertyIndexes = getListingModels().Property.schema.indexes().map(([fields]) => fields);
    const discoveryModels = getDiscoveryModels();
    const favoriteIndexes = discoveryModels.Favorite.schema.indexes().map(([fields]) => fields);
    const savedSearchIndexes = discoveryModels.SavedSearch.schema.indexes().map(([fields]) => fields);

    expect(propertyIndexes).toEqual(expect.arrayContaining([{ status: 1, updatedAt: -1, _id: -1 }]));
    expect(propertyIndexes.some((index) => index['location.approximatePoint'] === '2dsphere')).toBe(true);
    expect(favoriteIndexes).toEqual(expect.arrayContaining([{ userId: 1, listingId: 1 }]));
    expect(savedSearchIndexes).toEqual(expect.arrayContaining([{ userId: 1, updatedAt: -1, _id: -1 }]));
    expect(savedSearchIndexes).toEqual(expect.arrayContaining([{ userId: 1, quotaSlot: 1 }]));
  });
});

const propertyDocument = (
  id: Types.ObjectId,
  status: 'live' | 'manual_review',
  title: string,
  rent: number,
) => ({
  _id: id,
  ownerId: 'owner-mongo',
  managerIds: [],
  category: 'flat',
  publisherRole: 'property_owner',
  status,
  visibility: status === 'live' ? 'public_approx_area' : 'private',
  version: 1,
  createIdempotencyKey: `fixture-${id.toString()}`,
  liveAt: status === 'live' ? new Date('2026-10-01T00:00:00.000Z') : undefined,
  draft: {
    title,
    description: `${title} with public search text`,
    location: {
      address: {
        addressLine1: 'Private line',
        locality: 'Prem Nagar',
        city: 'Dehradun',
        state: 'Uttarakhand',
      },
      publicLocationLabel: 'Near UPES',
      publicLocationMode: 'near_landmark',
      approximateGeo: { latitude: 30.34, longitude: 77.95, precision: 'approximate' },
    },
    cost: { baseRentRupees: rent, depositRupees: rent },
    amenities: ['wifi'],
    details: { availabilityDate: '2026-10-01T00:00:00.000Z', furnishing: 'semi_furnished', bhk: 2 },
    policies: { tenantPreference: ['students'] },
    zeroBrokerageClaimed: true,
  },
  location: {
    city: 'Dehradun',
    locality: 'Prem Nagar',
    state: 'Uttarakhand',
    approximatePoint: { type: 'Point', coordinates: [77.95, 30.34] },
  },
});
