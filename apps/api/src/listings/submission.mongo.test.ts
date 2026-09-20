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
import { getMediaModels, MongooseMediaRepository } from '../media/mongooseRepository.js';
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
  mediaRepository = new MongooseMediaRepository(),
) => {
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listingRepository,
      mediaRepository,
    ),
    media: mediaRepository,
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
    models.ListingFingerprintGuard.deleteMany({}),
    models.ListingSubmissionAttemptCounter.deleteMany({}),
    mediaModels.MediaAsset.deleteMany({}),
    mediaModels.MediaListingState.deleteMany({}),
    mediaModels.MediaDeleteIdempotency.deleteMany({}),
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

  it('allows retry with the same key after missing photos are corrected', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('904');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);

    const missingPhotos = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-retry-media-904')
      .send(submitBody(draft.version));
    await attachRequiredPhotos(context, ownerId, draft.id);
    const corrected = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-retry-media-904')
      .send(submitBody(draft.version));
    const idempotencyCount = await getListingModels().ListingSubmissionIdempotency.countDocuments({
      key: 'mongo-submit-retry-media-904',
    });

    expect(missingPhotos.status).toBe(400);
    expect(missingPhotos.body.error.details.reasonCodes).toContain('required_photos_missing');
    expect(corrected.status).toBe(200);
    expect(corrected.body.data.submission.status).toBe('live');
    expect(idempotencyCount).toBe(1);
  });

  it('counts repeated failed submission attempts toward the deterministic threshold', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('905');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);

    const responses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      responses.push(
        await request(context.app)
          .post(`/api/v1/listings/${draft.id}/submit`)
          .set('Authorization', auth)
          .set('Idempotency-Key', `mongo-submit-repeated-${attempt}-905`)
          .send(submitBody(draft.version)),
      );
    }
    const checks = await getListingModels().AutomatedCheck.countDocuments({ propertyId: draft.id });

    expect(responses.every((response) => response.status === 400)).toBe(true);
    expect(responses[5]!.body.error.details.reasonCodes).toContain('repeated_submission_signal');
    expect(checks).toBe(6);
  });

  it('routes one of two simultaneous identical listings to manual review', async () => {
    const context = createMongoSubmissionTestApp();
    const firstAuth = token('906');
    const secondAuth = token('907');
    const firstOwnerId = await activateOwner(context.app, firstAuth);
    const secondOwnerId = await activateOwner(context.app, secondAuth);
    const first = await createDraft(context, firstAuth, completeDraft('Twin flat'));
    const second = await createDraft(context, secondAuth, completeDraft('Twin flat'));
    await attachRequiredPhotos(context, firstOwnerId, first.id);
    await attachRequiredPhotos(context, secondOwnerId, second.id);

    const responses = await Promise.all([
      request(context.app)
        .post(`/api/v1/listings/${first.id}/submit`)
        .set('Authorization', firstAuth)
        .set('Idempotency-Key', 'mongo-submit-duplicate-a-906')
        .send(submitBody(first.version)),
      request(context.app)
        .post(`/api/v1/listings/${second.id}/submit`)
        .set('Authorization', secondAuth)
        .set('Idempotency-Key', 'mongo-submit-duplicate-b-907')
        .send(submitBody(second.version)),
    ]);

    const statuses = responses.map((response) => response.body.data.submission.status).sort();
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(statuses).toEqual(['live', 'manual_review']);
    expect(
      responses.some((response) =>
        response.body.data.submission.reasonCodes.includes('duplicate_listing_signal'),
      ),
    ).toBe(true);
  });

  it('persists safe reason codes on automated-check and transition audit events', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('908');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth, completeDraft('Call 9999999999 for mongo flat'));
    await attachRequiredPhotos(context, ownerId, draft.id);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-audit-reasons-908')
      .send(submitBody(draft.version));
    const audits = await getListingModels().ListingAuditEvent.find({
      propertyId: draft.id,
      action: { $in: ['automated_check_completed', 'state_transitioned'] },
    }).lean<{ reasonCodes?: string[] }[]>();

    expect(submitted.status).toBe(200);
    expect(submitted.body.data.submission.status).toBe('manual_review');
    expect(audits.length).toBeGreaterThanOrEqual(2);
    expect(audits.every((audit) => audit.reasonCodes?.includes('contact_info_in_text'))).toBe(true);
  });

  it('rejects a media reorder that attempts to commit after submission publishes', async () => {
    let releaseReorder!: () => void;
    const reorderCanContinue = new Promise<void>((resolve) => {
      releaseReorder = resolve;
    });
    const mediaRepository = new MongooseMediaRepository({
      beforeReorderCommit: () => reorderCanContinue,
    });
    const context = createMongoSubmissionTestApp(new MongooseListingRepository(), mediaRepository);
    const auth = token('909');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);
    const mediaList = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);

    const orderedMediaIds = [...mediaList.body.data.results]
      .reverse()
      .map((asset: { id: string }) => asset.id);
    const reorder = request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({ version: mediaList.body.data.orderVersion, orderedMediaIds });
    const published = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-media-race-909')
      .send(submitBody(draft.version));
    releaseReorder();
    const reordered = await reorder;

    expect(published.status).toBe(200);
    expect(published.body.data.submission.status).toBe('live');
    expect(reordered.status).toBe(409);
    expect(reordered.body.error.code).toBe('STATE_CONFLICT');
  });
});
