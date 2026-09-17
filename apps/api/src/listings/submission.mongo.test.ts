import { parseEnvironment } from '@rental/config';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryMediaRepository } from '../media/memoryRepository.js';
import { getListingModels, MongooseListingRepository } from './mongooseRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Mongo Submission Test',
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
  LISTING_DECLARATION_VERSION: 'listing-declaration-2026-09-17',
});

let replSet: MongoMemoryReplSet | undefined;

const createMongoSubmissionTestApp = (
  listingRepository = new MongooseListingRepository(),
) => {
  const media = new InMemoryMediaRepository();
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listingRepository,
      media,
    ),
    media,
  };
};

const token = (id: string) => `Bearer dev:${id}:owner:+1555888${id.padStart(4, '0')}`;

const activateOwner = async (
  app: ReturnType<typeof createMongoSubmissionTestApp>['app'],
  auth: string,
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole: 'owner',
      device: { deviceId: `mongo-submit-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

const completeDraft = (title = 'Mongo submission flat') => ({
  category: 'flat',
  title,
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
    houseRules: ['Quiet hours after 10 PM'],
    familyBachelorPreference: 'family_or_bachelors',
    parking: 'two_wheeler',
  },
  amenities: ['wifi', 'laundry'],
  zeroBrokerageClaimed: true,
});

const createDraft = async (
  context: ReturnType<typeof createMongoSubmissionTestApp>,
  auth: string,
  body = completeDraft(),
) => {
  const response = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.listing as { id: string; version: number };
};

const attachRequiredPhotos = async (
  context: ReturnType<typeof createMongoSubmissionTestApp>,
  ownerId: string,
  listingId: string,
) => {
  for (const guidedLabel of ['cover', 'room', 'bathroom', 'kitchen', 'exterior'] as const) {
    const result = await context.media.createCompletedAsset(
      {
        listingId,
        ownerId,
        provider: 'memory',
        providerAssetId: `${listingId}-${guidedLabel}`,
        publicId: `${listingId}/${guidedLabel}`,
        resourceType: 'image',
        format: 'jpg',
        mimeType: 'image/jpeg',
        bytes: 900,
        width: 1200,
        height: 800,
        guidedLabel,
      },
      12,
    );
    expect(result.ok).toBe(true);
  }
};

const submitBody = (version: number) => ({
  version,
  declarationAccepted: true,
  declarationTextVersion: env.LISTING_DECLARATION_VERSION,
  termsAccepted: true,
});

beforeAll(async () => {
  const binaryCacheDir = join(process.cwd(), '.tmp', 'mongodb-binaries');
  await mkdir(binaryCacheDir, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR = binaryCacheDir;
  process.env.MONGOMS_PREFER_GLOBAL_PATH = 'false';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('listing-submission'));
  const models = getListingModels();
  await Promise.all(Object.values(models).map((model) => model.syncIndexes()));
}, 300_000);

beforeEach(async () => {
  const models = getListingModels();
  await Promise.all([
    models.Property.deleteMany({}),
    models.Unit.deleteMany({}),
    models.PublisherDeclaration.deleteMany({}),
    models.AutomatedCheck.deleteMany({}),
    models.ReviewDecision.deleteMany({}),
    models.ListingAuditEvent.deleteMany({}),
    models.ListingSubmissionIdempotency.deleteMany({}),
    models.ListingFingerprintGuard.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

describe('Phase 3C Mongo-backed listing submission transactions', () => {
  it('persists declaration, check, audit, fingerprint, and idempotency records consistently', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('901');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-consistent-901')
      .send(submitBody(draft.version));
    const models = getListingModels();
    const [listing, declarations, checks, idempotency, auditEvents, fingerprints] =
      await Promise.all([
        models.Property.findById(draft.id).lean<{ status: string; version: number } | null>(),
        models.PublisherDeclaration.countDocuments({ propertyId: draft.id }),
        models.AutomatedCheck.countDocuments({ propertyId: draft.id }),
        models.ListingSubmissionIdempotency.countDocuments({
          key: 'mongo-submit-consistent-901',
          status: 'stored',
        }),
        models.ListingAuditEvent.countDocuments({ propertyId: draft.id }),
        models.ListingFingerprintGuard.countDocuments({ listingId: draft.id }),
      ]);

    expect(submitted.status).toBe(200);
    expect(listing).toMatchObject({ status: 'live', version: 2 });
    expect(declarations).toBe(1);
    expect(checks).toBe(1);
    expect(idempotency).toBe(1);
    expect(auditEvents).toBeGreaterThanOrEqual(4);
    expect(fingerprints).toBe(1);
  });

  it('allows only one parallel different-key transition to publish', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('902');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const responses = await Promise.all([
      request(context.app)
        .post(`/api/v1/listings/${draft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'mongo-submit-a-902')
        .send(submitBody(draft.version)),
      request(context.app)
        .post(`/api/v1/listings/${draft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'mongo-submit-b-902')
        .send(submitBody(draft.version)),
    ]);
    const listing = await getListingModels().Property.findById(draft.id).lean<{
      status: string;
      version: number;
    } | null>();

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(listing).toMatchObject({ status: 'live', version: 2 });
  });

  it('rolls back the entire submission when Mongo finalization fails', async () => {
    let fail = true;
    const context = createMongoSubmissionTestApp(
      new MongooseListingRepository({
        failSubmitBeforeIdempotencyStore: () => fail,
      }),
    );
    const auth = token('903');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const failed = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-fail-903')
      .send(submitBody(draft.version));
    fail = false;
    const models = getListingModels();
    const [listing, declarations, checks, idempotency, auditEvents, fingerprints] =
      await Promise.all([
        models.Property.findById(draft.id).lean<{ status: string; version: number } | null>(),
        models.PublisherDeclaration.countDocuments({ propertyId: draft.id }),
        models.AutomatedCheck.countDocuments({ propertyId: draft.id }),
        models.ListingSubmissionIdempotency.countDocuments({
          key: 'mongo-submit-fail-903',
        }),
        models.ListingAuditEvent.countDocuments({ propertyId: draft.id }),
        models.ListingFingerprintGuard.countDocuments({ listingId: draft.id }),
      ]);

    expect(failed.status).toBe(500);
    expect(listing).toMatchObject({ status: 'draft', version: 1 });
    expect(declarations).toBe(0);
    expect(checks).toBe(0);
    expect(idempotency).toBe(0);
    expect(auditEvents).toBe(1);
    expect(fingerprints).toBe(0);
  });
});
