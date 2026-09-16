import { parseEnvironment } from '@rental/config';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryListingRepository } from './memoryRepository.js';
import { getListingModels, toStoredListing } from './mongooseRepository.js';
import type { StoredListing } from './repository.js';
import { toPublicListingDto } from './service.js';
import { Types } from 'mongoose';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Test',
  MONGODB_URI: 'mongodb://unused',
  CORS_ORIGINS: 'http://localhost',
  AUTH_PROVIDER: 'development',
  DEV_AUTH_ENABLED: 'true',
  LOG_LEVEL: 'fatal',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '100',
  OTP_PHONE_MAX_PER_WINDOW: '10',
  OTP_DEVICE_MAX_PER_WINDOW: '10',
  OTP_IP_MAX_PER_WINDOW: '10',
  OTP_RESEND_COOLDOWN_MS: '1',
  FIREBASE_FICTIONAL_TEST_NUMBERS: '+15555550100',
});

const createTestApp = () =>
  createApp(
    env,
    new DevelopmentAuthenticationProvider('test', true),
    new InMemoryAuthRepository(),
    new InMemoryListingRepository(),
  );
const token = (id: string, role: 'seeker' | 'owner' | 'pg_manager' | 'moderator' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555555${id.padStart(4, '0')}`;

const activatePublisher = async (
  app: ReturnType<typeof createTestApp>,
  auth: string,
  activeRole: 'owner' | 'pg_manager',
) => {
  await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `device-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
};

const fullEnoughDraft = {
  category: 'flat',
  title: 'Two bedroom flat near campus',
  location: {
    address: {
      addressLine1: 'Private address line',
      locality: 'Prem Nagar',
      city: 'Dehradun',
      state: 'Uttarakhand',
      postalCode: '248007',
    },
    publicLocationLabel: 'Near UPES',
    publicLocationMode: 'near_landmark',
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
} as const;

describe('Phase 3A listing draft API', () => {
  it('creates private drafts for owners and reports missing required fields', async () => {
    const app = createTestApp();
    const auth = token('101', 'owner');
    await activatePublisher(app, auth, 'owner');

    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ category: 'pg_hostel_bed' });

    expect(created.status).toBe(201);
    expect(created.body.data.listing.publisherRole).toBe('property_owner');
    expect(created.body.data.listing.status).toBe('draft');
    expect(created.body.data.listing.missingRequiredFields).toEqual(
      expect.arrayContaining([{ key: 'title', labelKey: 'listing.required.title' }]),
    );
  });

  it('creates private drafts for PG managers', async () => {
    const app = createTestApp();
    const auth = token('102', 'pg_manager');
    await activatePublisher(app, auth, 'pg_manager');

    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ category: 'pg_hostel_bed', title: 'PG bed' });

    expect(created.status).toBe(201);
    expect(created.body.data.listing.publisherRole).toBe('pg_manager');
  });

  it('rejects unauthenticated callers and seekers', async () => {
    const app = createTestApp();
    const seeker = token('103', 'seeker');
    await request(app)
      .post('/api/v1/session')
      .set('Authorization', seeker)
      .send({
        activeRole: 'seeker',
        device: { deviceId: 'device-seeker-103', platform: 'android' },
      });

    const unauthenticated = await request(app).post('/api/v1/listings').send({ category: 'flat' });
    const seekerCreate = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', seeker)
      .send({ category: 'flat' });

    expect(unauthenticated.status).toBe(401);
    expect(seekerCreate.status).toBe(403);
  });

  it('denies cross-owner private draft access', async () => {
    const app = createTestApp();
    const ownerA = token('104', 'owner');
    const ownerB = token('105', 'owner');
    await activatePublisher(app, ownerA, 'owner');
    await activatePublisher(app, ownerB, 'owner');
    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', ownerA)
      .send({ category: 'flat' });

    const denied = await request(app)
      .get(`/api/v1/listings/${created.body.data.listing.id}`)
      .set('Authorization', ownerB);

    expect(denied.status).toBe(404);
    expect(denied.body.error.code).toBe('NOT_FOUND');
  });

  it('autosaves owned drafts and lists mine', async () => {
    const app = createTestApp();
    const auth = token('106', 'owner');
    await activatePublisher(app, auth, 'owner');
    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ category: 'flat' });

    const updated = await request(app)
      .patch(`/api/v1/listings/${created.body.data.listing.id}`)
      .set('Authorization', auth)
      .send({
        version: 1,
        title: 'Autosaved title',
        location: { address: { locality: 'Ballupur', city: 'Dehradun' } },
      });
    const mine = await request(app).get('/api/v1/listings/mine').set('Authorization', auth);

    expect(updated.status).toBe(200);
    expect(updated.body.data.listing.version).toBe(2);
    expect(updated.body.data.listing.draft.title).toBe('Autosaved title');
    expect(mine.body.data.results).toHaveLength(1);
  });

  it('returns stale-version conflicts', async () => {
    const app = createTestApp();
    const auth = token('107', 'owner');
    await activatePublisher(app, auth, 'owner');
    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ category: 'flat' });
    await request(app)
      .patch(`/api/v1/listings/${created.body.data.listing.id}`)
      .set('Authorization', auth)
      .send({ version: 1, title: 'First save' });

    const stale = await request(app)
      .patch(`/api/v1/listings/${created.body.data.listing.id}`)
      .set('Authorization', auth)
      .send({ version: 1, title: 'Stale save' });

    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('rejects publication/state-transition attempts in Phase 3A', async () => {
    const app = createTestApp();
    const auth = token('108', 'owner');
    await activatePublisher(app, auth, 'owner');
    const created = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ category: 'flat' });

    const transition = await request(app)
      .patch(`/api/v1/listings/${created.body.data.listing.id}`)
      .set('Authorization', auth)
      .send({ version: 1, targetStatus: 'live' });

    expect(transition.status).toBe(409);
    expect(transition.body.error.code).toBe('STATE_CONFLICT');
  });

  it('rejects mass-assignment attempts', async () => {
    const app = createTestApp();
    const auth = token('109', 'owner');
    await activatePublisher(app, auth, 'owner');

    const massAssignment = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send({ ...fullEnoughDraft, ownerId: 'attacker', status: 'live' });

    expect(massAssignment.status).toBe(400);
    expect(massAssignment.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns the active requirements matrix for every approved category', async () => {
    const app = createTestApp();
    const auth = token('110', 'owner');
    await activatePublisher(app, auth, 'owner');
    const categories = [
      'pg_hostel_bed',
      'shared_room',
      'independent_room',
      'studio_1rk',
      'flat',
      'independent_house',
    ];

    for (const category of categories) {
      const response = await request(app)
        .get(`/api/v1/listing-requirements/${category}`)
        .set('Authorization', auth);
      expect(response.status).toBe(200);
      expect(response.body.data.matrix.category).toBe(category);
      expect(response.body.data.matrix.fields.length).toBeGreaterThan(0);
    }
  });
});

describe('Phase 3A listing persistence helpers', () => {
  it('keeps exact address out of public DTO shaping', () => {
    const listing: StoredListing = {
      id: 'listing-1',
      ownerId: 'owner-1',
      category: 'flat',
      publisherRole: 'property_owner',
      status: 'draft',
      draft: {
        title: fullEnoughDraft.title,
        location: fullEnoughDraft.location,
        cost: fullEnoughDraft.cost,
        details: fullEnoughDraft.details,
        policies: {
          tenantPreference: ['students'],
          houseRules: ['No brokerage'],
          familyBachelorPreference: 'family_or_bachelors',
          parking: 'two_wheeler',
        },
        amenities: ['wifi', 'laundry'],
        zeroBrokerageClaimed: true,
      },
      version: 1,
      createdAt: new Date('2026-09-16T00:00:00.000Z'),
      updatedAt: new Date('2026-09-16T00:00:00.000Z'),
    };

    const dto = toPublicListingDto(listing);

    expect(JSON.stringify(dto)).not.toContain('Private address line');
    expect(dto.location.publicLocationLabel).toBe('Near UPES');
  });

  it('uses safe Mongoose model caching and normalizes documents', () => {
    const first = getListingModels();
    const second = getListingModels();
    const id = new Types.ObjectId();
    const normalized = toStoredListing({
      _id: id,
      ownerId: 'owner-1',
      managerIds: [],
      category: 'flat',
      publisherRole: 'property_owner',
      status: 'draft',
      draft: { title: 'Cached model listing' },
      visibility: 'private',
      version: 3,
      createdAt: new Date('2026-09-16T00:00:00.000Z'),
      updatedAt: new Date('2026-09-16T00:00:00.000Z'),
    });

    expect(first.Property).toBe(second.Property);
    expect(normalized).toMatchObject({
      id: id.toString(),
      draft: { title: 'Cached model listing' },
      version: 3,
    });
  });

  it('does not introduce mandatory document fields in listing contracts or routes', () => {
    const contracts = readFileSync(
      resolve(process.cwd(), '../../packages/contracts/src/index.ts'),
      'utf8',
    );
    const routes = readFileSync(resolve(process.cwd(), 'src/listings/routes.ts'), 'utf8');
    expect(`${contracts}\n${routes}`).not.toMatch(
      /aadhaar|registry|lease|tax receipt|electricity bill|ownership document|identity document|property-control/i,
    );
  });
});
