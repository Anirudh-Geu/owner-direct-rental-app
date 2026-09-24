import { parseEnvironment } from '@rental/config';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OwnerListingDtoSchema, listingCategories } from '@rental/contracts';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { FakeMediaProvider } from '../media/fakeProvider.js';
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
  CLOUDINARY_UPLOAD_FOLDER: 'test-listing-submission-media',
  CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
  MEDIA_MAX_BYTES: '1000',
  MEDIA_MAX_PHOTOS_PER_LISTING: '8',
});

let replSet: MongoMemoryReplSet | undefined;

const createMongoSubmissionTestApp = (
  listingRepository = new MongooseListingRepository(),
  mediaRepository = new MongooseMediaRepository(),
) => {
  const provider = new FakeMediaProvider({
    ttlSeconds: env.CLOUDINARY_SIGNATURE_TTL_SECONDS,
    maxBytes: env.MEDIA_MAX_BYTES,
  });
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listingRepository,
      mediaRepository,
      provider,
    ),
    media: mediaRepository,
    provider,
  };
};

const token = (id: string, role: 'owner' | 'pg_manager' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555888${id.padStart(4, '0')}`;

const activateOwner = async (
  app: ReturnType<typeof createMongoSubmissionTestApp>['app'],
  auth: string,
  activeRole: 'owner' | 'pg_manager' = 'owner',
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `mongo-submit-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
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

const signPhoto = async (
  context: ReturnType<typeof createMongoSubmissionTestApp>,
  auth: string,
  listingId: string,
  guidedLabel: string,
) => {
  const signed = await request(context.app)
    .post(`/api/v1/listings/${listingId}/media/sign`)
    .set('Authorization', auth)
    .send({ fileName: `${guidedLabel}.jpg`, mimeType: 'image/jpeg', sizeBytes: 900 });
  expect(signed.status).toBe(200);
  return signed.body.data.upload as {
    publicId: string;
    params: { timestamp: number; signature: string };
  };
};

const completePhotoBody = (
  context: ReturnType<typeof createMongoSubmissionTestApp>,
  upload: Awaited<ReturnType<typeof signPhoto>>,
  guidedLabel: string,
) => {
  const version = 123;
  context.provider.seedResource({
    publicId: upload.publicId,
    version,
    format: 'jpg',
    mimeType: 'image/jpeg',
    bytes: 900,
    width: 1200,
    height: 800,
  });
  return {
    publicId: upload.publicId,
    version,
    signature: context.provider.uploadResponseSignature(upload.publicId, version),
    signedUploadTimestamp: upload.params.timestamp,
    signedUploadSignature: upload.params.signature,
    resourceType: 'image' as const,
    format: 'jpg' as const,
    mimeType: 'image/jpeg' as const,
    bytes: 900,
    width: 1200,
    height: 800,
    guidedLabel,
  };
};

const createBarrier = () => {
  let release!: () => void;
  let markReached!: () => void;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  const canContinue = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    reached,
    release,
    hook: async () => {
      markReached();
      await canContinue;
    },
  };
};

const waitForBarrier = async (barrier: Promise<void>) => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      barrier,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Expected media mutation barrier was not reached')), 2_000);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
};

const withTimeout = async <T>(promise: Promise<T>, label: string, ms = 5_000) => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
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

describe('Phase 3C Mongo-backed listing submission transactions', () => {
  it('creates schema-valid Step 1 drafts for every category and publisher role', async () => {
    const context = createMongoSubmissionTestApp();
    const roles = [
      { activeRole: 'owner' as const, publisherRole: 'property_owner' as const, idBase: 920 },
      { activeRole: 'pg_manager' as const, publisherRole: 'pg_manager' as const, idBase: 940 },
    ];

    for (const role of roles) {
      for (const [index, category] of listingCategories.entries()) {
        const auth = token(String(role.idBase + index), role.activeRole);
        await activateOwner(context.app, auth, role.activeRole);
        const created = await request(context.app)
          .post('/api/v1/listings')
          .set('Authorization', auth)
          .send({ category });

        expect(created.status).toBe(201);
        const listing = OwnerListingDtoSchema.parse(created.body.data.listing);
        expect(listing.category).toBe(category);
        expect(listing.publisherRole).toBe(role.publisherRole);
        expect(listing.status).toBe('draft');
        expect(listing.draft).toEqual({});
        expect(listing.draft.title).toBeUndefined();
        expect(listing.missingRequiredFields).toEqual(
          expect.arrayContaining([{ key: 'title', labelKey: 'listing.required.title' }]),
        );

        if (index === 0) {
          const submitted = await request(context.app)
            .post(`/api/v1/listings/${listing.id}/submit`)
            .set('Authorization', auth)
            .set('Idempotency-Key', `mongo-submit-incomplete-${role.activeRole}`)
            .send(submitBody(listing.version));

          expect(submitted.status).toBe(400);
          expect(submitted.body.error.code).toBe('VALIDATION_FAILED');
          expect(submitted.body.error.details.status).toBe('draft');
          expect(submitted.body.error.details.reasonCodes).toContain('required_fields_missing');
        }
      }
    }
  });

  it('keeps complete draft response fields unchanged', async () => {
    const context = createMongoSubmissionTestApp();
    const auth = token('960');
    await activateOwner(context.app, auth);
    const draft = completeDraft('Complete response flat');

    const created = await request(context.app)
      .post('/api/v1/listings')
      .set('Authorization', auth)
      .send(draft);
    const listing = OwnerListingDtoSchema.parse(created.body.data.listing);

    expect(created.status).toBe(201);
    expect(listing.draft).toEqual({
      title: draft.title,
      location: draft.location,
      cost: draft.cost,
      details: draft.details,
      policies: draft.policies,
      amenities: draft.amenities,
      zeroBrokerageClaimed: true,
    });
  });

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

  it('counts repeated attempts across clock-hour boundaries using the preceding rolling hour', async () => {
    const fixedNow = new Date('2026-09-20T10:00:30.000Z');
    const context = createMongoSubmissionTestApp(
      new MongooseListingRepository({ submissionNow: () => fixedNow }),
    );
    const auth = token('915');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await getListingModels().ListingSubmissionAttemptLedger.create({
      ownerId,
      attempts: [
        new Date('2026-09-20T08:59:59.999Z'),
        new Date('2026-09-20T09:01:00.000Z'),
        new Date('2026-09-20T09:59:59.999Z'),
        new Date('2026-09-20T10:00:00.000Z'),
        new Date('2026-09-20T10:00:01.000Z'),
        new Date('2026-09-20T10:00:15.000Z'),
      ],
    });

    const response = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-rolling-window-915')
      .send(submitBody(draft.version));
    const check = await getListingModels().AutomatedCheck.findOne({ propertyId: draft.id })
      .sort({ createdAt: -1 })
      .lean<{ evidence?: { recentSubmissionAttemptsLastHour?: number } } | null>();
    const ledger = await getListingModels().ListingSubmissionAttemptLedger.findOne({ ownerId }).lean<{
      attempts: Date[];
    } | null>();

    expect(response.status).toBe(400);
    expect(response.body.error.details.reasonCodes).toContain('repeated_submission_signal');
    expect(check?.evidence?.recentSubmissionAttemptsLastHour).toBe(5);
    expect(ledger?.attempts.map((attempt) => attempt.toISOString()).sort()).toEqual([
      '2026-09-20T09:01:00.000Z',
      '2026-09-20T09:59:59.999Z',
      '2026-09-20T10:00:00.000Z',
      '2026-09-20T10:00:01.000Z',
      '2026-09-20T10:00:15.000Z',
      '2026-09-20T10:00:30.000Z',
    ]);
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
    const barrier = createBarrier();
    const mediaRepository = new MongooseMediaRepository({
      beforeReorderCommit: barrier.hook,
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
    const originalOrder = mediaList.body.data.results.map((asset: { id: string }) => asset.id);
    const reorder = request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({ version: mediaList.body.data.orderVersion, orderedMediaIds })
      .then((response) => response);
    await waitForBarrier(barrier.reached);
    const published = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-media-race-909')
      .send(submitBody(draft.version));
    barrier.release();
    const reordered = await reorder;
    const models = getListingModels();
    const mediaModels = getMediaModels();
    const [listing, finalMedia] = await Promise.all([
      models.Property.findById(draft.id).lean<{ status: string; version: number } | null>(),
      mediaModels.MediaAsset.find({ listingId: draft.id, ownerId, status: 'ready' })
        .sort({ sortOrder: 1, createdAt: 1 })
        .lean<{ _id: mongoose.Types.ObjectId }[]>(),
    ]);

    expect(published.status).toBe(200);
    expect(published.body.data.submission.status).toBe('live');
    expect(reordered.status).toBe(409);
    expect(reordered.body.error.code).toBe('STATE_CONFLICT');
    expect(listing).toMatchObject({ status: 'live', version: 2 });
    expect(finalMedia.map((asset) => asset._id.toString())).toEqual(originalOrder);
  });

  it('keeps a listing draft when delete finalization removes a required ready photo before submission', async () => {
    const barrier = createBarrier();
    const mediaRepository = new MongooseMediaRepository({
      beforeFinalizeDeleteCommit: barrier.hook,
    });
    const context = createMongoSubmissionTestApp(new MongooseListingRepository(), mediaRepository);
    const auth = token('910');
    const ownerId = await activateOwner(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);
    const mediaList = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);
    const exterior = mediaList.body.data.results.find(
      (asset: { id: string; guidedLabel?: string }) => asset.guidedLabel === 'exterior',
    ) as { id: string };

    const deleteRequest = request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${exterior.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-delete-race-910')
      .send({ reason: 'owner removed photo' })
      .then((response) => response);
    await waitForBarrier(barrier.reached);
    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'mongo-submit-after-delete-race-910')
      .send(submitBody(draft.version));
    barrier.release();
    const deleted = await deleteRequest;
    const models = getListingModels();
    const mediaModels = getMediaModels();
    const [listing, deletedAsset, readyExteriorCount] = await Promise.all([
      models.Property.findById(draft.id).lean<{ status: string; version: number } | null>(),
      mediaModels.MediaAsset.findById(exterior.id).lean<{ status: string } | null>(),
      mediaModels.MediaAsset.countDocuments({
        listingId: draft.id,
        ownerId,
        guidedLabel: 'exterior',
        status: 'ready',
      }),
    ]);

    expect(submitted.status).toBe(400);
    expect(submitted.body.error.details.reasonCodes).toContain('required_photos_missing');
    expect(deleted.status).toBe(200);
    expect(listing).toMatchObject({ status: 'draft', version: 1 });
    expect(deletedAsset).toMatchObject({ status: 'deleted' });
    expect(readyExteriorCount).toBe(0);
  });

  it(
    'rejects a media completion that reaches its draft guard after submission publishes',
    async () => {
      const mediaBarrier = createBarrier();
      const mediaRepository = new MongooseMediaRepository({
        beforeCreateDraftGuard: mediaBarrier.hook,
      });
      const context = createMongoSubmissionTestApp(new MongooseListingRepository(), mediaRepository);
      const auth = token('911');
      const ownerId = await activateOwner(context.app, auth);
      const draft = await createDraft(context, auth);
      await attachRequiredPhotos(
        { ...context, media: new MongooseMediaRepository() },
        ownerId,
        draft.id,
      );
      const upload = await signPhoto(context, auth, draft.id, 'common_area');
      const completionBody = completePhotoBody(context, upload, 'common_area');

      const completion = request(context.app)
        .post(`/api/v1/listings/${draft.id}/media/complete`)
        .set('Authorization', auth)
        .send(completionBody)
        .then((response) => response);
      await waitForBarrier(mediaBarrier.reached);
      const published = await withTimeout(
        request(context.app)
          .post(`/api/v1/listings/${draft.id}/submit`)
          .set('Authorization', auth)
          .set('Idempotency-Key', 'mongo-submit-create-race-911')
          .send(submitBody(draft.version))
          .then((response) => response),
        'submission while media completion is paused',
      );
      mediaBarrier.release();
      const completed = await withTimeout(completion, 'media completion');
      const models = getListingModels();
      const mediaModels = getMediaModels();
      const [listing, readyCount, commonAreaCount] = await Promise.all([
        models.Property.findById(draft.id).lean<{ status: string; version: number } | null>(),
        mediaModels.MediaAsset.countDocuments({ listingId: draft.id, ownerId, status: 'ready' }),
        mediaModels.MediaAsset.countDocuments({
          listingId: draft.id,
          ownerId,
          guidedLabel: 'common_area',
          status: 'ready',
        }),
      ]);

      expect(published.status).toBe(200);
      expect(published.body.data.submission.status).toBe('live');
      expect(completed.status).toBe(409);
      expect(completed.body.error.code).toBe('STATE_CONFLICT');
      expect(listing).toMatchObject({ status: 'live', version: 2 });
      expect(readyCount).toBe(5);
      expect(commonAreaCount).toBe(0);
    },
    20_000,
  );
});
