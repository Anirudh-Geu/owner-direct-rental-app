import { parseEnvironment } from '@rental/config';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryListingRepository } from '../listings/memoryRepository.js';
import { InMemoryMediaRepository } from '../media/memoryRepository.js';
import { FakeMediaProvider } from '../media/fakeProvider.js';
import { InMemoryDiscoveryRepository } from './memoryRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Test',
  MONGODB_URI: 'mongodb://unused',
  CORS_ORIGINS: 'http://localhost',
  AUTH_PROVIDER: 'development',
  DEV_AUTH_ENABLED: 'true',
  LOG_LEVEL: 'fatal',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '500',
  OTP_PHONE_MAX_PER_WINDOW: '10',
  OTP_DEVICE_MAX_PER_WINDOW: '10',
  OTP_IP_MAX_PER_WINDOW: '10',
  OTP_RESEND_COOLDOWN_MS: '1',
  CLOUDINARY_UPLOAD_FOLDER: 'test-media',
  CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
  MEDIA_MAX_BYTES: '1000',
  MEDIA_MAX_PHOTOS_PER_LISTING: '4',
});

const createDiscoveryTestApp = () => {
  const listings = new InMemoryListingRepository();
  const media = new InMemoryMediaRepository();
  const provider = new FakeMediaProvider({
    ttlSeconds: env.CLOUDINARY_SIGNATURE_TTL_SECONDS,
    maxBytes: env.MEDIA_MAX_BYTES,
  });
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listings,
      media,
      provider,
      new InMemoryDiscoveryRepository(),
    ),
    listings,
  };
};

const token = (id: string, role: 'seeker' | 'owner' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555555${id.padStart(4, '0')}`;

const activate = async (
  app: ReturnType<typeof createDiscoveryTestApp>['app'],
  auth: string,
  activeRole: 'seeker' | 'owner',
) => {
  await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `device-discovery-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
    });
  if (activeRole === 'owner') {
    await request(app)
      .post('/api/v1/me/age-declaration')
      .set('Authorization', auth)
      .send({ confirmed18: true, consentVersion: 'age-v1' });
  }
};

const createListing = async (
  context: ReturnType<typeof createDiscoveryTestApp>,
  auth: string,
  title: string,
  overrides: Record<string, unknown> = {},
) => {
  const response = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send({
      category: 'flat',
      title,
      description: `${title} with wifi and quiet study space`,
      location: {
        address: {
          addressLine1: 'Private line must not leak',
          locality: 'Prem Nagar',
          city: 'Dehradun',
          state: 'Uttarakhand',
          postalCode: '248007',
        },
        publicLocationLabel: 'Near UPES',
        publicLocationMode: 'near_landmark',
        approximateGeo: { latitude: 30.34, longitude: 77.95, precision: 'approximate' },
      },
      cost: {
        baseRentRupees: 16000,
        depositRupees: 16000,
        maintenanceRupees: 0,
        mealChargeRupees: 0,
        electricityMethod: 'metered',
        waterRupees: 0,
        wifiRupees: 0,
      },
      details: {
        availabilityDate: '2026-10-01T00:00:00.000Z',
        minimumStayMonths: 0,
        noticePeriodDays: 30,
        furnishing: 'semi_furnished',
        floor: 2,
        sizeSqFt: 900,
        bhk: 2,
        bathroomCount: 2,
      },
      policies: {
        tenantPreference: ['students'],
        houseRules: ['No brokerage'],
        familyBachelorPreference: 'family_or_bachelors',
        parking: 'two_wheeler',
      },
      amenities: ['wifi', 'laundry'],
      zeroBrokerageClaimed: true,
      ...overrides,
    });
  expect(response.status).toBe(201);
  return response.body.data.listing as { id: string };
};

describe('Phase 4 public discovery API', () => {
  it('returns only live listings and never leaks exact address or owner identifiers', async () => {
    const context = createDiscoveryTestApp();
    const owner = token('401', 'owner');
    await activate(context.app, owner, 'owner');
    const live = await createListing(context, owner, 'Live flat near campus');
    const draft = await createListing(context, owner, 'Draft hidden flat');
    context.listings.setListingStatusForTest(live.id, 'live');

    const response = await request(context.app).get('/api/v1/listings/discover?city=Dehradun');
    const detail = await request(context.app).get(`/api/v1/listings/${live.id}/public`);
    const hidden = await request(context.app).get(`/api/v1/listings/${draft.id}/public`);

    expect(response.status).toBe(200);
    expect(response.body.data.results.map((item: { id: string }) => item.id)).toEqual([live.id]);
    expect(JSON.stringify(detail.body.data.listing)).not.toMatch(/ownerId|Private line|postalCode/);
    expect(detail.body.data.listing.location.approximateGeo).toEqual({
      latitude: 30.34,
      longitude: 77.95,
    });
    expect(hidden.status).toBe(404);
  });

  it('applies supported filters, text search and safe cursor rejection', async () => {
    const context = createDiscoveryTestApp();
    const owner = token('402', 'owner');
    await activate(context.app, owner, 'owner');
    const first = await createListing(context, owner, 'Budget wifi flat');
    const second = await createListing(context, owner, 'Premium family flat', {
      cost: {
        baseRentRupees: 30000,
        depositRupees: 30000,
        maintenanceRupees: 0,
        mealChargeRupees: 0,
        electricityMethod: 'metered',
        waterRupees: 0,
        wifiRupees: 0,
      },
    });
    context.listings.setListingStatusForTest(first.id, 'live');
    context.listings.setListingStatusForTest(second.id, 'live');

    const filtered = await request(context.app).get(
      '/api/v1/listings/search?q=wifi&maxRent=20000&amenities=wifi&zeroBrokerageOnly=true&limit=1',
    );
    const tampered = await request(context.app).get('/api/v1/listings/discover?cursor=not-a-cursor');

    expect(filtered.status).toBe(200);
    expect(filtered.body.data.results).toHaveLength(1);
    expect(filtered.body.data.results[0].id).toBe(first.id);
    expect(tampered.status).toBe(400);
    expect(tampered.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns approximate map points for bounding-box and nearby discovery', async () => {
    const context = createDiscoveryTestApp();
    const owner = token('403', 'owner');
    await activate(context.app, owner, 'owner');
    const live = await createListing(context, owner, 'Map visible flat');
    context.listings.setListingStatusForTest(live.id, 'live');

    const box = await request(context.app).get(
      '/api/v1/listings/map?north=31&south=30&east=78&west=77&limit=20',
    );
    const nearby = await request(context.app).get(
      '/api/v1/listings/map?latitude=30.34&longitude=77.95&radiusKm=5',
    );

    expect(box.body.data.results[0].listingId).toBe(live.id);
    expect(nearby.body.data.results[0].location.approximateGeo).toEqual({
      latitude: 30.34,
      longitude: 77.95,
    });
    expect(JSON.stringify(nearby.body.data.results)).not.toMatch(/Private line|ownerId/);
  });

  it('keeps favorites idempotent and hides listings that are no longer live', async () => {
    const context = createDiscoveryTestApp();
    const owner = token('404', 'owner');
    const seeker = token('405', 'seeker');
    await activate(context.app, owner, 'owner');
    await activate(context.app, seeker, 'seeker');
    const live = await createListing(context, owner, 'Favorite flat');
    context.listings.setListingStatusForTest(live.id, 'live');

    const first = await request(context.app)
      .post(`/api/v1/me/favorites/${live.id}`)
      .set('Authorization', seeker);
    const replay = await request(context.app)
      .post(`/api/v1/me/favorites/${live.id}`)
      .set('Authorization', seeker);
    context.listings.setListingStatusForTest(live.id, 'hidden');
    const list = await request(context.app).get('/api/v1/me/favorites').set('Authorization', seeker);

    expect(first.status).toBe(201);
    expect(replay.body.data.favorite.id).toBe(first.body.data.favorite.id);
    expect(list.body.data.results[0]).toMatchObject({
      listingId: live.id,
      listing: null,
      hidden: true,
      hiddenReason: 'not_live',
    });
  });

  it('enforces saved-search ownership, limits, validation, version conflicts and deletion', async () => {
    const context = createDiscoveryTestApp();
    const seeker = token('406', 'seeker');
    const other = token('407', 'seeker');
    await activate(context.app, seeker, 'seeker');
    await activate(context.app, other, 'seeker');

    const created = await request(context.app)
      .post('/api/v1/me/saved-searches')
      .set('Authorization', seeker)
      .send({ name: 'Campus flats', filters: { city: 'Dehradun', maxRent: 20000 } });
    const renamed = await request(context.app)
      .patch(`/api/v1/me/saved-searches/${created.body.data.savedSearch.id}`)
      .set('Authorization', seeker)
      .send({ expectedVersion: 1, name: 'Renamed flats' });
    const stale = await request(context.app)
      .patch(`/api/v1/me/saved-searches/${created.body.data.savedSearch.id}`)
      .set('Authorization', seeker)
      .send({ expectedVersion: 1, name: 'Stale name' });
    const crossUser = await request(context.app)
      .patch(`/api/v1/me/saved-searches/${created.body.data.savedSearch.id}`)
      .set('Authorization', other)
      .send({ expectedVersion: 2, name: 'Other user' });
    const deleted = await request(context.app)
      .delete(`/api/v1/me/saved-searches/${created.body.data.savedSearch.id}`)
      .set('Authorization', seeker);

    expect(created.status).toBe(201);
    expect(renamed.body.data.savedSearch.version).toBe(2);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(crossUser.status).toBe(404);
    expect(deleted.status).toBe(200);
  });
});
