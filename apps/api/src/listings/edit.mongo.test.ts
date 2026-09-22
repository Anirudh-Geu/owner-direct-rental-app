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
  APP_NAME: 'Mongo Edit Review Test',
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
  LISTING_FINGERPRINT_PEPPER: 'mongo-edit-fingerprint-pepper',
  CLOUDINARY_UPLOAD_FOLDER: 'test-listing-edit-media',
  CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
  MEDIA_MAX_BYTES: '1000',
  MEDIA_MAX_PHOTOS_PER_LISTING: '8',
});

let replSet: MongoMemoryReplSet | undefined;

const token = (id: string) => `Bearer dev:${id}:owner:+1555777${id.padStart(4, '0')}`;

const createMongoEditTestApp = (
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
    listings: listingRepository,
  };
};

const completeDraft = (
  title = 'Mongo edit flat',
  addressLine1 = 'Private address line',
) => ({
  category: 'flat',
  title,
  location: {
    address: {
      addressLine1,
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

const activateOwner = async (
  app: ReturnType<typeof createMongoEditTestApp>['app'],
  auth: string,
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole: 'owner',
      device: { deviceId: `mongo-edit-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

const attachRequiredPhotos = async (
  context: ReturnType<typeof createMongoEditTestApp>,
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

const createLiveListing = async (
  context: ReturnType<typeof createMongoEditTestApp>,
  auth: string,
  draft = completeDraft(),
) => {
  const ownerId = await activateOwner(context.app, auth);
  const created = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send(draft);
  expect(created.status).toBe(201);
  await attachRequiredPhotos(context, ownerId, created.body.data.listing.id);
  const submitted = await request(context.app)
    .post(`/api/v1/listings/${created.body.data.listing.id}/submit`)
    .set('Authorization', auth)
    .set('Idempotency-Key', `mongo-edit-submit-${created.body.data.listing.id}`)
    .send({
      version: created.body.data.listing.version,
      declarationAccepted: true,
      declarationTextVersion: env.LISTING_DECLARATION_VERSION,
      termsAccepted: true,
    });
  expect(submitted.status).toBe(200);
  expect(submitted.body.data.submission.status).toBe('live');
  return {
    ownerId,
    listingId: created.body.data.listing.id as string,
    version: submitted.body.data.submission.version as number,
  };
};

const decideMaterialRevision = async (
  context: ReturnType<typeof createMongoEditTestApp>,
  listingId: string,
  expectedVersion: number,
  decision: 'approve' | 'request_changes' | 'reject',
  key: string,
) => {
  const reasonCode = decision === 'approve' ? 'meets_policy' : 'missing_or_unclear_information';
  const result = await context.listings.decideListingReview({
    actorId: 'mongo-edit-admin',
    listingId,
    idempotencyKey: key,
    requestFingerprint: `${key}:${decision}:${expectedVersion}`,
    decision,
    reasonCode,
    expectedVersion,
  });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Unexpected decision persistence result: ${result.reason}`);
  expect(result.stored.ok).toBe(true);
  if (!result.stored.ok) throw new Error(result.stored.message);
  return result.stored;
};

const fingerprintGuardFor = async (listingId: string) =>
  getListingModels().ListingFingerprintGuard.findOne({ listingId }).lean<{
    normalizedAddressHash: string;
    contentFingerprintHash: string;
    unitFingerprintHash: string;
  } | null>();

beforeAll(async () => {
  const binaryCacheDir = join(process.cwd(), '.tmp', 'mongodb-binaries');
  await mkdir(binaryCacheDir, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR = binaryCacheDir;
  process.env.MONGOMS_PREFER_GLOBAL_PATH = 'false';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('listing-edit'));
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

describe('Phase 3F Mongo-backed material edit duplicate checks', () => {
  it('routes a material edit matching another listing fingerprint to manual review', async () => {
    const context = createMongoEditTestApp();
    const first = await createLiveListing(
      context,
      token('931'),
      completeDraft('Twin flat', 'Twin private line'),
    );
    const second = await createLiveListing(
      context,
      token('932'),
      completeDraft('Different flat', 'Different private line'),
    );

    const edited = await request(context.app)
      .post(`/api/v1/listings/${second.listingId}/edit`)
      .set('Authorization', token('932'))
      .set('Idempotency-Key', 'mongo-edit-duplicate-932')
      .send({
        expectedVersion: second.version,
        patch: {
          title: 'Twin flat',
          location: { address: { addressLine1: 'Twin private line' } },
        },
      });
    const check = await getListingModels().AutomatedCheck.findById(
      edited.body.data.edit.checkRunId,
    ).lean<{ evidence?: { exactFingerprintMatches?: number } } | null>();

    expect(first.listingId).not.toBe(second.listingId);
    expect(edited.status).toBe(200);
    expect(edited.body.data.edit.pendingRevision).toMatchObject({ status: 'manual_review' });
    expect(edited.body.data.edit.reasonCodes).toContain('duplicate_listing_signal');
    expect(check?.evidence?.exactFingerprintMatches).toBe(1);
  });

  it('approval of a duplicate-signaled revision removes the stale old live fingerprint guard', async () => {
    const context = createMongoEditTestApp();
    const first = await createLiveListing(
      context,
      token('938'),
      completeDraft('Approved twin flat', 'Approved twin private line'),
    );
    const second = await createLiveListing(
      context,
      token('939'),
      completeDraft('Old second flat', 'Old second private line'),
    );
    const oldSecondGuard = await fingerprintGuardFor(second.listingId);

    const edited = await request(context.app)
      .post(`/api/v1/listings/${second.listingId}/edit`)
      .set('Authorization', token('939'))
      .set('Idempotency-Key', 'mongo-edit-duplicate-approve-939')
      .send({
        expectedVersion: second.version,
        patch: {
          title: 'Approved twin flat',
          location: { address: { addressLine1: 'Approved twin private line' } },
        },
      });
    await decideMaterialRevision(
      context,
      second.listingId,
      edited.body.data.edit.version,
      'approve',
      'mongo-edit-approve-duplicate-939',
    );
    const [approved, firstGuard, secondGuard] = await Promise.all([
      getListingModels().Property.findById(second.listingId).lean<{
        draft: { title?: string };
        pendingRevision?: unknown;
      } | null>(),
      fingerprintGuardFor(first.listingId),
      fingerprintGuardFor(second.listingId),
    ]);
    const third = await createLiveListing(
      context,
      token('940'),
      completeDraft('Third unique flat', 'Third unique private line'),
    );
    const oldRepresentationEdit = await request(context.app)
      .post(`/api/v1/listings/${third.listingId}/edit`)
      .set('Authorization', token('940'))
      .set('Idempotency-Key', 'mongo-edit-old-second-representation-940')
      .send({
        expectedVersion: third.version,
        patch: {
          title: 'Old second flat',
          location: { address: { addressLine1: 'Old second private line' } },
        },
      });
    const approvedRepresentationEdit = await request(context.app)
      .post(`/api/v1/listings/${third.listingId}/edit`)
      .set('Authorization', token('940'))
      .set('Idempotency-Key', 'mongo-edit-approved-representation-940')
      .send({
        expectedVersion: oldRepresentationEdit.body.data.edit.version,
        patch: {
          title: 'Approved twin flat',
          location: { address: { addressLine1: 'Approved twin private line' } },
        },
      });

    expect(edited.body.data.edit.reasonCodes).toContain('duplicate_listing_signal');
    expect(approved).toMatchObject({ draft: { title: 'Approved twin flat' } });
    expect(approved?.pendingRevision).toBeUndefined();
    expect(firstGuard).toBeTruthy();
    expect(secondGuard).toBeNull();
    expect(oldSecondGuard).toBeTruthy();
    expect(oldRepresentationEdit.status).toBe(200);
    expect(oldRepresentationEdit.body.data.edit.pendingRevision).toBeUndefined();
    expect(oldRepresentationEdit.body.data.edit.reasonCodes).not.toContain(
      'duplicate_listing_signal',
    );
    expect(approvedRepresentationEdit.status).toBe(200);
    expect(approvedRepresentationEdit.body.data.edit.pendingRevision).toMatchObject({
      status: 'manual_review',
    });
    expect(approvedRepresentationEdit.body.data.edit.reasonCodes).toContain(
      'duplicate_listing_signal',
    );
  });

  it.each([
    ['request_changes', 'changes_required'],
    ['reject', 'rejected'],
  ] as const)(
    '%s preserves the old approved representation and fingerprint guard for duplicate revisions',
    async (decision, expectedPendingStatus) => {
      const context = createMongoEditTestApp();
      await createLiveListing(
        context,
        token(decision === 'request_changes' ? '941' : '944'),
        completeDraft(`Nonapproval twin ${decision}`, `Nonapproval twin line ${decision}`),
      );
      const second = await createLiveListing(
        context,
        token(decision === 'request_changes' ? '942' : '945'),
        completeDraft(`Nonapproval old ${decision}`, `Nonapproval old line ${decision}`),
      );
      const oldSecondGuard = await fingerprintGuardFor(second.listingId);

      const edited = await request(context.app)
        .post(`/api/v1/listings/${second.listingId}/edit`)
        .set('Authorization', token(decision === 'request_changes' ? '942' : '945'))
        .set('Idempotency-Key', `mongo-edit-nonapproval-${decision}`)
        .send({
          expectedVersion: second.version,
          patch: {
            title: `Nonapproval twin ${decision}`,
            location: { address: { addressLine1: `Nonapproval twin line ${decision}` } },
          },
        });
      await decideMaterialRevision(
        context,
        second.listingId,
        edited.body.data.edit.version,
        decision,
        `mongo-edit-decision-nonapproval-${decision}`,
      );
      const afterDecision = await getListingModels().Property.findById(second.listingId).lean<{
        draft: { title?: string };
        pendingRevision?: { status?: string };
      } | null>();
      const secondGuard = await fingerprintGuardFor(second.listingId);
      const third = await createLiveListing(
        context,
        token(decision === 'request_changes' ? '943' : '946'),
        completeDraft(`Nonapproval third ${decision}`, `Nonapproval third line ${decision}`),
      );
      const oldRepresentationEdit = await request(context.app)
        .post(`/api/v1/listings/${third.listingId}/edit`)
        .set('Authorization', token(decision === 'request_changes' ? '943' : '946'))
        .set('Idempotency-Key', `mongo-edit-nonapproval-old-${decision}`)
        .send({
          expectedVersion: third.version,
          patch: {
            title: `Nonapproval old ${decision}`,
            location: { address: { addressLine1: `Nonapproval old line ${decision}` } },
          },
        });

      expect(edited.body.data.edit.reasonCodes).toContain('duplicate_listing_signal');
      expect(afterDecision).toMatchObject({
        draft: { title: `Nonapproval old ${decision}` },
        pendingRevision: { status: expectedPendingStatus },
      });
      expect(secondGuard).toMatchObject({
        normalizedAddressHash: oldSecondGuard?.normalizedAddressHash,
        contentFingerprintHash: oldSecondGuard?.contentFingerprintHash,
        unitFingerprintHash: oldSecondGuard?.unitFingerprintHash,
      });
      expect(oldRepresentationEdit.status).toBe(200);
      expect(oldRepresentationEdit.body.data.edit.pendingRevision).toMatchObject({
        status: 'manual_review',
      });
      expect(oldRepresentationEdit.body.data.edit.reasonCodes).toContain(
        'duplicate_listing_signal',
      );
    },
  );

  it('concurrent approval and owner edit cannot leave stale fingerprint guard state', async () => {
    const context = createMongoEditTestApp();
    const first = await createLiveListing(
      context,
      token('947'),
      completeDraft('Concurrent twin flat', 'Concurrent twin private line'),
    );
    const second = await createLiveListing(
      context,
      token('948'),
      completeDraft('Concurrent old flat', 'Concurrent old private line'),
    );
    const edited = await request(context.app)
      .post(`/api/v1/listings/${second.listingId}/edit`)
      .set('Authorization', token('948'))
      .set('Idempotency-Key', 'mongo-edit-concurrent-duplicate-948')
      .send({
        expectedVersion: second.version,
        patch: {
          title: 'Concurrent twin flat',
          location: { address: { addressLine1: 'Concurrent twin private line' } },
        },
      });

    const [approval, ownerEdit] = await Promise.all([
      decideMaterialRevision(
        context,
        second.listingId,
        edited.body.data.edit.version,
        'approve',
        'mongo-edit-concurrent-approve-948',
      ),
      request(context.app)
        .post(`/api/v1/listings/${second.listingId}/edit`)
        .set('Authorization', token('948'))
        .set('Idempotency-Key', 'mongo-edit-concurrent-owner-948')
        .send({
          expectedVersion: edited.body.data.edit.version,
          patch: { description: 'Owner edit racing approval' },
        }),
    ]);
    const [listing, firstGuard, secondGuard] = await Promise.all([
      getListingModels().Property.findById(second.listingId).lean<{
        draft: { title?: string };
        version: number;
        pendingRevision?: unknown;
      } | null>(),
      fingerprintGuardFor(first.listingId),
      fingerprintGuardFor(second.listingId),
    ]);

    expect(approval.ok).toBe(true);
    expect(ownerEdit.status).toBe(409);
    expect(['STATE_CONFLICT', 'VERSION_CONFLICT']).toContain(ownerEdit.body.error.code);
    expect(listing).toMatchObject({ draft: { title: 'Concurrent twin flat' } });
    expect(listing?.pendingRevision).toBeUndefined();
    expect(firstGuard).toBeTruthy();
    expect(secondGuard).toBeNull();
  });

  it('does not count the current listing fingerprint as its own duplicate', async () => {
    const context = createMongoEditTestApp();
    const live = await createLiveListing(context, token('933'), completeDraft('Self flat'));

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', token('933'))
      .set('Idempotency-Key', 'mongo-edit-self-933')
      .send({
        expectedVersion: live.version,
        patch: { description: 'Freshly painted and ready for tenants' },
      });
    const check = await getListingModels().AutomatedCheck.findById(
      edited.body.data.edit.checkRunId,
    ).lean<{ evidence?: { exactFingerprintMatches?: number } } | null>();

    expect(edited.status).toBe(200);
    expect(edited.body.data.edit.status).toBe('live');
    expect(edited.body.data.edit.pendingRevision).toBeUndefined();
    expect(edited.body.data.edit.reasonCodes).not.toContain('duplicate_listing_signal');
    expect(check?.evidence?.exactFingerprintMatches).toBe(0);
  });

  it('counts repeated material-edit attempts with a rolling sixty-minute boundary', async () => {
    const fixedNow = new Date('2026-09-22T10:00:30.000Z');
    const context = createMongoEditTestApp(
      new MongooseListingRepository({ editNow: () => fixedNow }),
    );
    const live = await createLiveListing(context, token('934'), completeDraft('Rolling edit flat'));
    await getListingModels().ListingSubmissionAttemptLedger.updateOne(
      { ownerId: live.ownerId },
      {
        $set: {
          attempts: [
            new Date('2026-09-22T08:59:59.999Z'),
            new Date('2026-09-22T09:01:00.000Z'),
            new Date('2026-09-22T09:59:59.999Z'),
            new Date('2026-09-22T10:00:00.000Z'),
            new Date('2026-09-22T10:00:01.000Z'),
            new Date('2026-09-22T10:00:15.000Z'),
          ],
        },
      },
      { upsert: true },
    );

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', token('934'))
      .set('Idempotency-Key', 'mongo-edit-repeated-934')
      .send({
        expectedVersion: live.version,
        patch: { cost: { baseRentRupees: 400 } },
      });
    const check = await getListingModels().AutomatedCheck.findById(
      edited.body.data.edit.checkRunId,
    ).lean<{ evidence?: { recentSubmissionAttemptsLastHour?: number } } | null>();
    const ledger = await getListingModels().ListingSubmissionAttemptLedger.findOne({
      ownerId: live.ownerId,
    }).lean<{ attempts: Date[] } | null>();

    expect(edited.status).toBe(200);
    expect(edited.body.data.edit.reasonCodes).toContain('repeated_submission_signal');
    expect(check?.evidence?.recentSubmissionAttemptsLastHour).toBe(5);
    expect(ledger?.attempts.map((attempt) => attempt.toISOString()).sort()).toEqual([
      '2026-09-22T09:01:00.000Z',
      '2026-09-22T09:59:59.999Z',
      '2026-09-22T10:00:00.000Z',
      '2026-09-22T10:00:01.000Z',
      '2026-09-22T10:00:15.000Z',
      '2026-09-22T10:00:30.000Z',
    ]);
  });

  it('rolls back failed material edit finalization without leaked side effects', async () => {
    let fail = true;
    const context = createMongoEditTestApp(
      new MongooseListingRepository({ failEditBeforeIdempotencyStore: () => fail }),
    );
    const live = await createLiveListing(context, token('935'), completeDraft('Rollback flat'));
    const models = getListingModels();
    const before = {
      checks: await models.AutomatedCheck.countDocuments({ propertyId: live.listingId }),
      audits: await models.ListingAuditEvent.countDocuments({ propertyId: live.listingId }),
      attempts: await models.ListingSubmissionAttemptLedger.findOne({ ownerId: live.ownerId }).lean<{
        attempts: Date[];
      } | null>(),
      fingerprint: await models.ListingFingerprintGuard.findOne({
        listingId: live.listingId,
      }).lean(),
    };

    const failed = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', token('935'))
      .set('Idempotency-Key', 'mongo-edit-rollback-935')
      .send({
        expectedVersion: live.version,
        patch: { description: 'Rollback edit should disappear' },
      });
    fail = false;
    const [listing, checks, audits, idempotency, attempts, fingerprint] = await Promise.all([
      models.Property.findById(live.listingId).lean<{
        version: number;
        pendingRevision?: unknown;
      } | null>(),
      models.AutomatedCheck.countDocuments({ propertyId: live.listingId }),
      models.ListingAuditEvent.countDocuments({ propertyId: live.listingId }),
      models.ListingEditIdempotency.countDocuments({ key: 'mongo-edit-rollback-935' }),
      models.ListingSubmissionAttemptLedger.findOne({ ownerId: live.ownerId }).lean<{
        attempts: Date[];
      } | null>(),
      models.ListingFingerprintGuard.findOne({ listingId: live.listingId }).lean(),
    ]);

    expect(failed.status).toBe(500);
    expect(listing).toMatchObject({ version: live.version });
    expect(listing?.pendingRevision).toBeUndefined();
    expect(checks).toBe(before.checks);
    expect(audits).toBe(before.audits);
    expect(idempotency).toBe(0);
    expect(attempts?.attempts).toEqual(before.attempts?.attempts);
    expect(fingerprint).toMatchObject({
      normalizedAddressHash: before.fingerprint?.normalizedAddressHash,
      contentFingerprintHash: before.fingerprint?.contentFingerprintHash,
      unitFingerprintHash: before.fingerprint?.unitFingerprintHash,
    });
  });

  it('keeps audit changed-field metadata redacted and bounded', async () => {
    const context = createMongoEditTestApp();
    const live = await createLiveListing(context, token('936'), completeDraft('Audit flat'));

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', token('936'))
      .set('Idempotency-Key', 'mongo-edit-audit-936')
      .send({
        expectedVersion: live.version,
        patch: {
          title: 'Call 9999999999 audit@example.com',
          location: { address: { addressLine1: 'Flat 9, Secret Building' } },
        },
      });
    const audit = await getListingModels().ListingAuditEvent.findOne({
      propertyId: live.listingId,
      action: 'edit_revision_created',
    }).lean<{ safeMetadata?: unknown } | null>();
    const serializedAudit = JSON.stringify(audit?.safeMetadata);
    const serializedChangedFields = JSON.stringify(edited.body.data.edit.changedFields);

    expect(edited.status).toBe(200);
    expect(serializedAudit).toContain('changedFields');
    expect(serializedAudit).not.toMatch(/9999999999|audit@example\.com|Secret Building/i);
    expect(serializedChangedFields).not.toMatch(/9999999999|audit@example\.com|Secret Building/i);
    expect(serializedChangedFields).toMatch(/\[redacted-phone\]|\[redacted-email\]|changed/);
  });

  it('uses HMAC-peppered fingerprint material instead of raw address hashes', async () => {
    const context = createMongoEditTestApp();
    const live = await createLiveListing(
      context,
      token('937'),
      completeDraft('Pepper flat', 'Pepper private line'),
    );
    const guard = await getListingModels().ListingFingerprintGuard.findOne({
      listingId: live.listingId,
    }).lean<{ normalizedAddressHash?: string } | null>();
    const rawSha = createHash('sha256')
      .update('pepper private line|prem nagar|dehradun|248007')
      .digest('hex');

    expect(guard?.normalizedAddressHash).toMatch(/^[a-f0-9]{64}$/);
    expect(guard?.normalizedAddressHash).not.toBe(rawSha);
  });
});
