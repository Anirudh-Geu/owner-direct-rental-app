import { parseEnvironment } from '@rental/config';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { FakeMediaProvider } from '../media/fakeProvider.js';
import { getMediaModels, MongooseMediaRepository } from '../media/mongooseRepository.js';
import { getListingModels, MongooseListingRepository } from './mongooseRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Mongo Admin Review Test',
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
  CLOUDINARY_UPLOAD_FOLDER: 'test-admin-review-media',
  CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
  MEDIA_MAX_BYTES: '1000',
  MEDIA_MAX_PHOTOS_PER_LISTING: '8',
});

let replSet: MongoMemoryReplSet | undefined;

const token = (id: string, role: 'owner' | 'moderator' | 'administrator' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555666${id.padStart(4, '0')}`;
const moderatorToken = 'Bearer dev:mongo-moderator:moderator';
const adminToken = 'Bearer dev:mongo-admin:administrator';

const createMongoReviewTestApp = async (
  listingRepository = new MongooseListingRepository(),
  mediaRepository = new MongooseMediaRepository(),
) => {
  const authRepository = new InMemoryAuthRepository();
  const now = new Date('2026-09-21T08:00:00.000Z');
  const moderator = await authRepository.createUser({
    providerUid: 'mongo-moderator',
    roles: ['moderator'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: now,
    phoneVerifiedAt: now,
    preferences: { marketingConsent: false, analyticsOptIn: false },
    consentVersions: {},
  });
  const admin = await authRepository.createUser({
    providerUid: 'mongo-admin',
    roles: ['administrator'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: now,
    phoneVerifiedAt: now,
    preferences: { marketingConsent: false, analyticsOptIn: false },
    consentVersions: {},
  });
  const provider = new FakeMediaProvider({
    ttlSeconds: env.CLOUDINARY_SIGNATURE_TTL_SECONDS,
    maxBytes: env.MEDIA_MAX_BYTES,
  });
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      authRepository,
      listingRepository,
      mediaRepository,
      provider,
    ),
    media: mediaRepository,
    moderatorId: moderator.id,
    adminId: admin.id,
  };
};

const activateOwner = async (
  app: Awaited<ReturnType<typeof createMongoReviewTestApp>>['app'],
  auth: string,
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({ activeRole: 'owner', device: { deviceId: `mongo-review-${auth.slice(-6)}`, platform: 'android' } });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

const completeDraft = (title = 'Call 9999999999 for mongo review flat') => ({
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

const attachRequiredPhotos = async (
  context: Awaited<ReturnType<typeof createMongoReviewTestApp>>,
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

const createManualReviewListing = async (
  context: Awaited<ReturnType<typeof createMongoReviewTestApp>>,
  suffix: string,
) => {
  const auth = token(`8${suffix}`);
  const ownerId = await activateOwner(context.app, auth);
  const created = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send(completeDraft(`Call 9999999999 for mongo review flat ${suffix}`));
  expect(created.status).toBe(201);
  await attachRequiredPhotos(context, ownerId, created.body.data.listing.id);
  const submitted = await request(context.app)
    .post(`/api/v1/listings/${created.body.data.listing.id}/submit`)
    .set('Authorization', auth)
    .set('Idempotency-Key', `mongo-review-submit-${suffix}`)
    .send({
      version: created.body.data.listing.version,
      declarationAccepted: true,
      declarationTextVersion: env.LISTING_DECLARATION_VERSION,
      termsAccepted: true,
    });
  expect(submitted.status).toBe(200);
  expect(submitted.body.data.submission.status).toBe('manual_review');
  return {
    listingId: created.body.data.listing.id as string,
    version: submitted.body.data.submission.version as number,
  };
};

const reviewDecisionFingerprint = (input: {
  actorId: string;
  listingId: string;
  body: unknown;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'POST',
        path: `/admin/listing-reviews/${input.listingId}/decisions`,
        actorId: input.actorId,
        body: input.body,
      }),
    )
    .digest('hex');

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

beforeAll(async () => {
  const binaryCacheDir = join(process.cwd(), '.tmp', 'mongodb-binaries');
  await mkdir(binaryCacheDir, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR = binaryCacheDir;
  process.env.MONGOMS_PREFER_GLOBAL_PATH = 'false';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('admin-review'));
  const models = getListingModels();
  const mediaModels = getMediaModels();
  await Promise.all([
    ...Object.values(models).map((model) => model.syncIndexes()),
    ...Object.values(mediaModels).map((model) => model.syncIndexes()),
  ]);
}, 300_000);

beforeEach(async () => {
  const models = getListingModels();
  const mediaModels = getMediaModels();
  await Promise.all([
    models.Property.deleteMany({}),
    models.Unit.deleteMany({}),
    models.PublisherDeclaration.deleteMany({}),
    models.AutomatedCheck.deleteMany({}),
    models.ReviewDecision.deleteMany({}),
    models.ListingAuditEvent.deleteMany({}),
    models.ListingSubmissionIdempotency.deleteMany({}),
    models.ListingEditIdempotency.deleteMany({}),
    models.ListingReviewDecisionIdempotency.deleteMany({}),
    models.ListingFingerprintGuard.deleteMany({}),
    models.ListingSubmissionAttemptLedger.deleteMany({}),
    mediaModels.MediaAsset.deleteMany({}),
    mediaModels.MediaListingState.deleteMany({}),
    mediaModels.MediaDeleteIdempotency.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

describe('Phase 3E Mongo-backed review decisions', () => {
  it('filters queue reasons only through the latest automated check run', async () => {
    const context = await createMongoReviewTestApp();
    const review = await createManualReviewListing(context, '804');
    await getListingModels().AutomatedCheck.create({
      runId: `old-check-${review.listingId}`,
      propertyId: review.listingId,
      triggeredBy: 'test-owner',
      trigger: 'submit',
      result: 'manual_review',
      reasonCodes: ['duplicate_listing_signal'],
      messages: ['Old duplicate signal'],
      createdAt: new Date('2026-09-21T07:00:00.000Z'),
    });

    const oldReason = await request(context.app)
      .get('/api/v1/admin/listing-reviews?reasonCode=duplicate_listing_signal')
      .set('Authorization', moderatorToken);
    const currentReason = await request(context.app)
      .get('/api/v1/admin/listing-reviews?reasonCode=contact_info_in_text')
      .set('Authorization', moderatorToken);

    expect(oldReason.status).toBe(200);
    expect(oldReason.body.data.results).toHaveLength(0);
    expect(currentReason.body.data.results.map((item: { listingId: string }) => item.listingId)).toContain(
      review.listingId,
    );
  });

  it('keeps latest-check reason filtering paginated without historical check matches', async () => {
    const context = await createMongoReviewTestApp();
    const first = await createManualReviewListing(context, '807');
    const oldOnly = await createManualReviewListing(context, '808');
    const second = await createManualReviewListing(context, '809');
    await getListingModels().AutomatedCheck.create({
      runId: `old-only-${oldOnly.listingId}`,
      propertyId: oldOnly.listingId,
      triggeredBy: 'test-owner',
      trigger: 'submit',
      result: 'manual_review',
      reasonCodes: ['duplicate_listing_signal'],
      messages: ['Historical duplicate signal'],
      createdAt: new Date('2026-09-21T07:00:00.000Z'),
    });

    const firstPage = await request(context.app)
      .get('/api/v1/admin/listing-reviews?reasonCode=contact_info_in_text&limit=1&order=oldest')
      .set('Authorization', moderatorToken);
    const secondPage = await request(context.app)
      .get(
        `/api/v1/admin/listing-reviews?reasonCode=contact_info_in_text&limit=1&order=oldest&cursor=${encodeURIComponent(firstPage.body.data.nextCursor)}`,
      )
      .set('Authorization', moderatorToken);
    const historicalReason = await request(context.app)
      .get('/api/v1/admin/listing-reviews?reasonCode=duplicate_listing_signal&limit=1&order=oldest')
      .set('Authorization', moderatorToken);

    expect(firstPage.status).toBe(200);
    expect(firstPage.body.data.results).toHaveLength(1);
    expect(firstPage.body.data.results[0].listingId).toBe(first.listingId);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.data.results).toHaveLength(1);
    expect(secondPage.body.data.results[0].listingId).toBe(oldOnly.listingId);
    expect(secondPage.body.data.results[0].listingId).not.toBe(first.listingId);
    expect([first.listingId, oldOnly.listingId, second.listingId]).toContain(
      secondPage.body.data.results[0].listingId,
    );
    expect(historicalReason.status).toBe(200);
    expect(historicalReason.body.data.results).toHaveLength(0);
  });

  it('rejects structurally invalid Mongo queue cursors', async () => {
    const context = await createMongoReviewTestApp();
    await createManualReviewListing(context, '805');
    const structurallyInvalid = Buffer.from(
      JSON.stringify({ submittedAt: '2026-09-21T08:00:00.000Z', id: 'not-an-object-id' }),
      'utf8',
    ).toString('base64url');

    const response = await request(context.app)
      .get(`/api/v1/admin/listing-reviews?cursor=${encodeURIComponent(structurallyInvalid)}`)
      .set('Authorization', moderatorToken);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('persists listing state, decision, idempotency, and audit atomically', async () => {
    const context = await createMongoReviewTestApp();
    const review = await createManualReviewListing(context, '801');

    const decided = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'mongo-review-approve-801')
      .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version });
    const replay = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'mongo-review-approve-801')
      .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version });
    const models = getListingModels();
    const [listing, decisions, idempotency, audit] = await Promise.all([
      models.Property.findById(review.listingId).lean<{ status: string; version: number } | null>(),
      models.ReviewDecision.countDocuments({ targetId: review.listingId }),
      models.ListingReviewDecisionIdempotency.countDocuments({
        key: 'mongo-review-approve-801',
        status: 'stored',
      }),
      models.ListingAuditEvent.countDocuments({
        propertyId: review.listingId,
        action: 'moderation_decision_applied',
      }),
    ]);

    expect(decided.status).toBe(200);
    expect(replay.body.data).toEqual(decided.body.data);
    expect(listing).toMatchObject({ status: 'live', version: 3 });
    expect(decisions).toBe(1);
    expect(idempotency).toBe(1);
    expect(audit).toBe(1);
  });

  it('converges simultaneous identical same-key decisions without duplicate writes', async () => {
    const context = await createMongoReviewTestApp();
    const review = await createManualReviewListing(context, '806');
    const body = { decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version };

    const [first, second] = await Promise.all([
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
        .set('Authorization', moderatorToken)
        .set('Idempotency-Key', 'mongo-review-same-key-806')
        .send(body),
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
        .set('Authorization', moderatorToken)
        .set('Idempotency-Key', 'mongo-review-same-key-806')
        .send(body),
    ]);
    const models = getListingModels();
    const [listing, decisions, idempotency, audit] = await Promise.all([
      models.Property.findById(review.listingId).lean<{ status: string; version: number } | null>(),
      models.ReviewDecision.countDocuments({ targetId: review.listingId }),
      models.ListingReviewDecisionIdempotency.countDocuments({
        key: 'mongo-review-same-key-806',
        status: 'stored',
      }),
      models.ListingAuditEvent.countDocuments({
        propertyId: review.listingId,
        action: 'moderation_decision_applied',
      }),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual(first.body.data);
    expect(listing).toMatchObject({ status: 'live', version: 3 });
    expect(decisions).toBe(1);
    expect(idempotency).toBe(1);
    expect(audit).toBe(1);
  });

  it('returns retryable in-progress for identical same-key decisions with no stored result yet', async () => {
    const context = await createMongoReviewTestApp();
    const review = await createManualReviewListing(context, '810');
    const body = { decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version };
    const models = getListingModels();
    await models.ListingReviewDecisionIdempotency.create({
      key: 'mongo-review-in-progress-810',
      actorId: context.moderatorId,
      listingId: review.listingId,
      requestFingerprint: reviewDecisionFingerprint({
        actorId: context.moderatorId,
        listingId: review.listingId,
        body,
      }),
      status: 'in_progress',
    });

    const response = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'mongo-review-in-progress-810')
      .send(body);
    const [listing, decisions, audit, idempotency] = await Promise.all([
      models.Property.findById(review.listingId).lean<{ status: string; version: number } | null>(),
      models.ReviewDecision.countDocuments({ targetId: review.listingId }),
      models.ListingAuditEvent.countDocuments({
        propertyId: review.listingId,
        action: 'moderation_decision_applied',
      }),
      models.ListingReviewDecisionIdempotency.countDocuments({
        key: 'mongo-review-in-progress-810',
        status: 'in_progress',
      }),
    ]);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_IN_PROGRESS');
    expect(listing).toMatchObject({ status: 'manual_review', version: 2 });
    expect(decisions).toBe(0);
    expect(audit).toBe(0);
    expect(idempotency).toBe(1);
  });

  it('allows only one concurrent decision and rolls back failed finalization', async () => {
    const context = await createMongoReviewTestApp();
    const race = await createManualReviewListing(context, '802');
    const responses = await Promise.all([
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${race.listingId}/decisions`)
        .set('Authorization', moderatorToken)
        .set('Idempotency-Key', 'mongo-review-race-a-802')
        .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: race.version }),
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${race.listingId}/decisions`)
        .set('Authorization', adminToken)
        .set('Idempotency-Key', 'mongo-review-race-b-802')
        .send({
          decision: 'reject',
          reasonCode: 'unsafe_or_fraud_risk',
          expectedVersion: race.version,
        }),
    ]);

    let fail = true;
    const failing = await createMongoReviewTestApp(
      new MongooseListingRepository({
        failReviewDecisionBeforeIdempotencyStore: () => fail,
      }),
      new MongooseMediaRepository(),
    );
    const rollback = await createManualReviewListing(failing, '803');
    const failed = await request(failing.app)
      .post(`/api/v1/admin/listing-reviews/${rollback.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'mongo-review-fail-803')
      .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: rollback.version });
    fail = false;
    const models = getListingModels();
    const [rolledBackListing, rolledBackDecision, rolledBackAudit, rolledBackIdempotency] =
      await Promise.all([
        models.Property.findById(rollback.listingId).lean<{ status: string; version: number } | null>(),
        models.ReviewDecision.countDocuments({ targetId: rollback.listingId }),
        models.ListingAuditEvent.countDocuments({
          propertyId: rollback.listingId,
          action: 'moderation_decision_applied',
        }),
        models.ListingReviewDecisionIdempotency.countDocuments({
          key: 'mongo-review-fail-803',
        }),
      ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(failed.status).toBe(500);
    expect(rolledBackListing).toMatchObject({ status: 'manual_review', version: 2 });
    expect(rolledBackDecision).toBe(0);
    expect(rolledBackAudit).toBe(0);
    expect(rolledBackIdempotency).toBe(0);
  });
});
