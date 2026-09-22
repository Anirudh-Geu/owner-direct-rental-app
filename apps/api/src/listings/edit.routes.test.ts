import { parseEnvironment } from '@rental/config';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryMediaRepository } from '../media/memoryRepository.js';
import { InMemoryListingRepository } from './memoryRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Edit Review Test',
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

const createEditTestApp = async () => {
  const authRepository = new InMemoryAuthRepository();
  const media = new InMemoryMediaRepository();
  const listings = new InMemoryListingRepository(media);
  const now = new Date('2026-09-22T08:00:00.000Z');
  await authRepository.createUser({
    providerUid: 'edit-moderator',
    roles: ['moderator'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: now,
    phoneVerifiedAt: now,
    preferences: { marketingConsent: false, analyticsOptIn: false },
    consentVersions: {},
  });
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      authRepository,
      listings,
      media,
    ),
    listings,
    media,
  };
};

const token = (id: string, role: 'owner' | 'pg_manager' | 'seeker' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555888${id.padStart(4, '0')}`;
const moderatorToken = 'Bearer dev:edit-moderator:moderator';

const completeFlatDraft = (title = 'Two bedroom flat near campus') => ({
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

const activate = async (
  app: Awaited<ReturnType<typeof createEditTestApp>>['app'],
  auth: string,
  activeRole: 'owner' | 'pg_manager' | 'seeker' = 'owner',
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `edit-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

const attachRequiredPhotos = async (
  context: Awaited<ReturnType<typeof createEditTestApp>>,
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
  context: Awaited<ReturnType<typeof createEditTestApp>>,
  auth: string,
  title = 'Two bedroom flat near campus',
) => {
  const ownerId = await activate(context.app, auth);
  const created = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send(completeFlatDraft(title));
  expect(created.status).toBe(201);
  await attachRequiredPhotos(context, ownerId, created.body.data.listing.id);
  const submitted = await request(context.app)
    .post(`/api/v1/listings/${created.body.data.listing.id}/submit`)
    .set('Authorization', auth)
    .set('Idempotency-Key', `submit-${created.body.data.listing.id}`)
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

describe('Phase 3F safe listing edits', () => {
  it('requires owner or PG-manager ownership and rejects seekers/cross-owner edits', async () => {
    const context = await createEditTestApp();
    const owner = token('901');
    const seeker = token('902', 'seeker');
    const other = token('903');
    const live = await createLiveListing(context, owner);
    await activate(context.app, seeker, 'seeker');
    await activate(context.app, other);

    const unauthenticated = await request(context.app).post(`/api/v1/listings/${live.listingId}/edit`);
    const seekerEdit = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', seeker)
      .set('Idempotency-Key', 'edit-seeker-902')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 1 } } });
    const crossOwner = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', other)
      .set('Idempotency-Key', 'edit-cross-903')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 1 } } });

    expect(unauthenticated.status).toBe(401);
    expect(seekerEdit.status).toBe(403);
    expect(crossOwner.status).toBe(404);
  });

  it('applies harmless availability edits while the listing remains live', async () => {
    const context = await createEditTestApp();
    const auth = token('904', 'pg_manager');
    const live = await createLiveListing(context, auth);

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-harmless-904')
      .send({
        expectedVersion: live.version,
        patch: { details: { availableBeds: 2, availabilityDate: '2026-11-01T00:00:00.000Z' } },
      });

    expect(edited.status).toBe(200);
    expect(edited.body.data.edit).toMatchObject({
      classification: 'harmless',
      status: 'live',
      version: live.version + 1,
      manualReviewRequired: false,
    });
    expect(edited.body.data.edit.changedFields.map((field: { path: string }) => field.path)).toEqual(
      expect.arrayContaining(['details.availableBeds', 'details.availabilityDate']),
    );
  });

  it.each([
    ['category', 'material-category', { category: 'studio_1rk', patch: { details: { unitAvailable: true } } }],
    ['title/description', 'material-title', { patch: { title: 'Updated flat title', description: 'Freshly painted unit' } }],
    ['public location', 'material-public-location', { patch: { location: { publicLocationLabel: 'Near clock tower' } } }],
    ['private location', 'material-private-location', { patch: { location: { address: { addressLine1: 'Changed private line' } } } }],
    ['costs', 'material-costs', { patch: { cost: { baseRentRupees: 17000 } } }],
    ['amenities', 'material-amenities', { patch: { amenities: ['wifi', 'laundry', 'power_backup'] } }],
    ['category details', 'material-details', { patch: { details: { sizeSqFt: 950 } } }],
    ['tenant policies', 'material-policies', { patch: { policies: { houseRules: ['Quiet hours after 9 PM'] } } }],
  ])('classifies %s edits as material', async (_label, suffix, editBody) => {
    const context = await createEditTestApp();
    const auth = token(suffix.replace(/\D/g, '').padEnd(3, '0'));
    const live = await createLiveListing(context, auth);

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', `edit-${suffix}`)
      .send({ expectedVersion: live.version, ...editBody });

    expect(edited.status).toBe(200);
    expect(edited.body.data.edit.classification).toBe('material');
    expect(edited.body.data.edit.changedFields.length).toBeGreaterThan(0);
  });

  it('creates a pending material revision for suspicious edits without changing live fields', async () => {
    const context = await createEditTestApp();
    const auth = token('905');
    const live = await createLiveListing(context, auth, 'Original live title');

    const edited = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-material-review-905')
      .send({
        expectedVersion: live.version,
        patch: { title: 'Call 9999999999 for updated flat' },
      });
    const fetched = await request(context.app)
      .get(`/api/v1/listings/${live.listingId}`)
      .set('Authorization', auth);
    const review = await request(context.app)
      .get(`/api/v1/admin/listing-reviews/${live.listingId}`)
      .set('Authorization', moderatorToken);
    const serializedReview = JSON.stringify(review.body);

    expect(edited.status).toBe(200);
    expect(edited.body.data.edit.pendingRevision).toMatchObject({ status: 'manual_review' });
    expect(fetched.body.data.listing).toMatchObject({
      status: 'live',
      draft: { title: 'Original live title' },
    });
    expect(review.status).toBe(200);
    expect(review.body.data.review).toMatchObject({
      reviewKind: 'material_edit',
      listing: { draft: { title: 'Call 9999999999 for updated flat' } },
    });
    expect(serializedReview).not.toMatch(/fingerprint|providerAssetId|publicId|ipHash|deviceHash/i);
  });

  it('prevents prohibited zero-brokerage and document-proof field mutations', async () => {
    const context = await createEditTestApp();
    const auth = token('906');
    const live = await createLiveListing(context, auth);

    const brokerage = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-prohibited-906')
      .send({
        expectedVersion: live.version,
        patch: { zeroBrokerageClaimed: false },
      });
    const documentField = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-document-field-906')
      .send({
        expectedVersion: live.version,
        patch: { ownershipDocument: 'not allowed' },
      });

    expect(brokerage.status).toBe(400);
    expect(brokerage.body.error.code).toBe('VALIDATION_FAILED');
    expect(documentField.status).toBe(400);
    expect(JSON.stringify(documentField.body)).not.toMatch(/aadhaar|registry|lease/i);
  });

  it('treats guided-photo changes as material but unsupported on live listings and guards stale media snapshots', async () => {
    const context = await createEditTestApp();
    const auth = token('912');
    const live = await createLiveListing(context, auth);

    const liveMediaMutation = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'room.jpg', mimeType: 'image/jpeg', sizeBytes: 900, guidedLabel: 'room' });
    const staleMediaSnapshotEdit = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-stale-media-912')
      .send({
        expectedVersion: live.version,
        expectedMediaOrderVersion: 999,
        patch: { title: 'Updated title with stale media snapshot' },
      });

    expect(liveMediaMutation.status).toBe(409);
    expect(liveMediaMutation.body.error.code).toBe('STATE_CONFLICT');
    expect(staleMediaSnapshotEdit.status).toBe(409);
    expect(staleMediaSnapshotEdit.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('handles stale versions and idempotent retries safely', async () => {
    const context = await createEditTestApp();
    const auth = token('907');
    const live = await createLiveListing(context, auth);

    const first = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-retry-907')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 2 } } });
    const replay = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-retry-907')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 2 } } });
    const conflict = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-retry-907')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 3 } } });
    const stale = await request(context.app)
      .post(`/api/v1/listings/${live.listingId}/edit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'edit-stale-907')
      .send({ expectedVersion: live.version, patch: { details: { availableBeds: 4 } } });

    expect(first.status).toBe(200);
    expect(replay.body.data).toEqual(first.body.data);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('applies approved material revisions and preserves live data on request changes', async () => {
    const context = await createEditTestApp();
    const approveAuth = token('908');
    const changesAuth = token('909');
    const approveLive = await createLiveListing(context, approveAuth, 'Approval original');
    const changesLive = await createLiveListing(context, changesAuth, 'Changes original');

    const pendingApprove = await request(context.app)
      .post(`/api/v1/listings/${approveLive.listingId}/edit`)
      .set('Authorization', approveAuth)
      .set('Idempotency-Key', 'edit-review-approve-908')
      .send({ expectedVersion: approveLive.version, patch: { title: 'Call 9999999999 approval' } });
    const pendingChanges = await request(context.app)
      .post(`/api/v1/listings/${changesLive.listingId}/edit`)
      .set('Authorization', changesAuth)
      .set('Idempotency-Key', 'edit-review-changes-909')
      .send({ expectedVersion: changesLive.version, patch: { title: 'Call 9999999999 changes' } });

    const approved = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${approveLive.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'edit-decision-approve-908')
      .send({
        decision: 'approve',
        reasonCode: 'meets_policy',
        expectedVersion: pendingApprove.body.data.edit.version,
      });
    const requested = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${changesLive.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'edit-decision-changes-909')
      .send({
        decision: 'request_changes',
        reasonCode: 'missing_or_unclear_information',
        expectedVersion: pendingChanges.body.data.edit.version,
      });
    const approvedFetch = await request(context.app)
      .get(`/api/v1/listings/${approveLive.listingId}`)
      .set('Authorization', approveAuth);
    const changesFetch = await request(context.app)
      .get(`/api/v1/listings/${changesLive.listingId}`)
      .set('Authorization', changesAuth);

    expect(approved.status).toBe(200);
    expect(approvedFetch.body.data.listing).toMatchObject({
      status: 'live',
      draft: { title: 'Call 9999999999 approval' },
    });
    expect(approvedFetch.body.data.listing.pendingRevision).toBeUndefined();
    expect(requested.status).toBe(200);
    expect(changesFetch.body.data.listing).toMatchObject({
      status: 'live',
      draft: { title: 'Changes original' },
      pendingRevision: { status: 'changes_required' },
    });
  });
});
