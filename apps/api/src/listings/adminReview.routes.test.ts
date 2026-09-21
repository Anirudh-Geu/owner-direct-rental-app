import { parseEnvironment } from '@rental/config';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryMediaRepository } from '../media/memoryRepository.js';
import { InMemoryListingRepository } from './memoryRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Admin Review Test',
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

const createReviewTestApp = async () => {
  const authRepository = new InMemoryAuthRepository();
  const media = new InMemoryMediaRepository();
  const listings = new InMemoryListingRepository(media);
  const now = new Date('2026-09-21T08:00:00.000Z');
  const moderator = await authRepository.createUser({
    providerUid: 'moderator-1',
    phoneMasked: '+91******1111',
    phoneVerifiedAt: now,
    roles: ['moderator'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: now,
    preferences: { marketingConsent: false, analyticsOptIn: false },
    consentVersions: {},
  });
  const admin = await authRepository.createUser({
    providerUid: 'admin-1',
    phoneMasked: '+91******2222',
    phoneVerifiedAt: now,
    roles: ['administrator'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: now,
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
    moderatorId: moderator.id,
    adminId: admin.id,
  };
};

const token = (id: string, role: 'owner' | 'seeker' | 'moderator' | 'administrator' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555999${id.padStart(4, '0')}`;
const moderatorToken = 'Bearer dev:moderator-1:moderator';
const adminToken = 'Bearer dev:admin-1:administrator';

const completeFlatDraft = (title = 'Call 9999999999 for review flat') => ({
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

const activateOwner = async (app: Awaited<ReturnType<typeof createReviewTestApp>>['app'], auth: string) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({ activeRole: 'owner', device: { deviceId: `review-${auth.slice(-6)}`, platform: 'android' } });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

const createDraft = async (
  context: Awaited<ReturnType<typeof createReviewTestApp>>,
  auth: string,
  body = completeFlatDraft(),
) => {
  const created = await request(context.app).post('/api/v1/listings').set('Authorization', auth).send(body);
  expect(created.status).toBe(201);
  return created.body.data.listing as { id: string; version: number };
};

const attachRequiredPhotos = async (
  context: Awaited<ReturnType<typeof createReviewTestApp>>,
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

const createManualReviewListing = async (
  context: Awaited<ReturnType<typeof createReviewTestApp>>,
  suffix: string,
  body = completeFlatDraft(`Call 9999999999 for review flat ${suffix}`),
) => {
  const auth = token(`7${suffix}`);
  const ownerId = await activateOwner(context.app, auth);
  const draft = await createDraft(context, auth, body);
  await attachRequiredPhotos(context, ownerId, draft.id);
  const submitted = await request(context.app)
    .post(`/api/v1/listings/${draft.id}/submit`)
    .set('Authorization', auth)
    .set('Idempotency-Key', `submit-review-${suffix}`)
    .send(submitBody(draft.version));
  expect(submitted.status).toBe(200);
  expect(submitted.body.data.submission.status).toBe('manual_review');
  return { listingId: draft.id, ownerId, version: submitted.body.data.submission.version as number };
};

describe('Phase 3E admin listing review API', () => {
  it('requires moderator or administrator access for review queue and decisions', async () => {
    const context = await createReviewTestApp();
    const owner = token('701');
    await activateOwner(context.app, owner);

    const unauthenticated = await request(context.app).get('/api/v1/admin/listing-reviews');
    const ownerRead = await request(context.app)
      .get('/api/v1/admin/listing-reviews')
      .set('Authorization', owner);
    const moderatorRead = await request(context.app)
      .get('/api/v1/admin/listing-reviews')
      .set('Authorization', moderatorToken);

    expect(unauthenticated.status).toBe(401);
    expect(ownerRead.status).toBe(403);
    expect(moderatorRead.status).toBe(200);
  });

  it('lists only active manual-review listings with filters and stable cursor pagination', async () => {
    const context = await createReviewTestApp();
    const first = await createManualReviewListing(context, '702');
    const second = await createManualReviewListing(context, '703');
    const decided = await createManualReviewListing(context, '711');
    context.listings.setListingStatusForTest(decided.listingId, 'live');

    const page = await request(context.app)
      .get('/api/v1/admin/listing-reviews?limit=1&reasonCode=contact_info_in_text&order=oldest')
      .set('Authorization', moderatorToken);
    const secondPage = await request(context.app)
      .get(
        `/api/v1/admin/listing-reviews?limit=1&reasonCode=contact_info_in_text&order=oldest&cursor=${encodeURIComponent(page.body.data.nextCursor)}`,
      )
      .set('Authorization', moderatorToken);

    expect(page.status).toBe(200);
    expect(page.body.data.results).toHaveLength(1);
    expect(page.body.data.results[0].listingId).toBe(first.listingId);
    expect(secondPage.body.data.results).toHaveLength(1);
    expect(secondPage.body.data.results[0].listingId).toBe(second.listingId);
  });

  it('rejects malformed review queue cursors with validation errors', async () => {
    const context = await createReviewTestApp();
    await createManualReviewListing(context, '712');
    const invalidDateCursor = Buffer.from(
      JSON.stringify({ submittedAt: 'not-a-date', id: 'abc' }),
      'utf8',
    ).toString('base64url');

    const malformed = await request(context.app)
      .get('/api/v1/admin/listing-reviews?cursor=not-a-cursor')
      .set('Authorization', moderatorToken);
    const invalidDate = await request(context.app)
      .get(`/api/v1/admin/listing-reviews?cursor=${encodeURIComponent(invalidDateCursor)}`)
      .set('Authorization', moderatorToken);

    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_FAILED');
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('uses only the latest automated check run when filtering by reason', async () => {
    const context = await createReviewTestApp();
    const review = await createManualReviewListing(context, '713');
    context.listings.addHistoricalAutomatedCheckForTest({
      listingId: review.listingId,
      reasonCodes: ['duplicate_listing_signal'],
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

  it('keeps cursor pagination stable when manual-review submissions share a timestamp', async () => {
    const context = await createReviewTestApp();
    const first = await createManualReviewListing(context, '714');
    const second = await createManualReviewListing(context, '715');
    const sameSubmittedAt = new Date('2026-09-21T10:00:00.000Z');
    context.listings.setListingSubmittedAtForTest(first.listingId, sameSubmittedAt);
    context.listings.setListingSubmittedAtForTest(second.listingId, sameSubmittedAt);

    const firstPage = await request(context.app)
      .get('/api/v1/admin/listing-reviews?limit=1&order=oldest')
      .set('Authorization', moderatorToken);
    const secondPage = await request(context.app)
      .get(
        `/api/v1/admin/listing-reviews?limit=1&order=oldest&cursor=${encodeURIComponent(firstPage.body.data.nextCursor)}`,
      )
      .set('Authorization', moderatorToken);

    expect(firstPage.status).toBe(200);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.data.results[0].listingId).not.toBe(firstPage.body.data.results[0].listingId);
  });

  it('returns review detail without raw evidence, hashes, or provider identifiers', async () => {
    const context = await createReviewTestApp();
    const review = await createManualReviewListing(context, '704');

    const detail = await request(context.app)
      .get(`/api/v1/admin/listing-reviews/${review.listingId}`)
      .set('Authorization', moderatorToken);
    const serialized = JSON.stringify(detail.body);

    expect(detail.status).toBe(200);
    expect(detail.body.data.review.listing.status).toBe('manual_review');
    expect(detail.body.data.review.publisher).toMatchObject({
      phoneVerified: true,
      declarationTextVersion: env.LISTING_DECLARATION_VERSION,
    });
    expect(detail.body.data.review.media).toHaveLength(5);
    expect(detail.body.data.review.risk.reasonCodes).toContain('contact_info_in_text');
    expect(serialized).not.toMatch(
      /fingerprint|evidence|ipHash|deviceHash|providerAssetId|publicId|ownerId|actorId|phoneMasked/i,
    );
  });

  it('approves, requests changes, and rejects eligible manual-review listings', async () => {
    const context = await createReviewTestApp();
    const approve = await createManualReviewListing(context, '705');
    const changes = await createManualReviewListing(context, '706');
    const reject = await createManualReviewListing(context, '707');

    const approved = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${approve.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-approve-705')
      .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: approve.version });
    const requested = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${changes.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-changes-706')
      .send({
        decision: 'request_changes',
        reasonCode: 'missing_or_unclear_information',
        note: 'Clarify title and remove contact number.',
        expectedVersion: changes.version,
      });
    const rejected = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${reject.listingId}/decisions`)
      .set('Authorization', adminToken)
      .set('Idempotency-Key', 'review-reject-707')
      .send({
        decision: 'reject',
        reasonCode: 'unsafe_or_fraud_risk',
        expectedVersion: reject.version,
      });

    expect(approved.body.data.listing.status).toBe('live');
    expect(requested.body.data.listing.status).toBe('changes_required');
    expect(rejected.body.data.listing.status).toBe('rejected');
    expect(context.listings.listAuditEventsForTest(approve.listingId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'moderation_decision_applied', toStatus: 'live' }),
      ]),
    );
  });

  it('rejects invalid reasons, stale versions, invalid source states, and conflicting key reuse', async () => {
    const context = await createReviewTestApp();
    const review = await createManualReviewListing(context, '708');

    const invalidReason = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-invalid-reason-708')
      .send({ decision: 'approve', reasonCode: 'unsafe_or_fraud_risk', expectedVersion: review.version });
    const stale = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-stale-708')
      .send({ decision: 'reject', reasonCode: 'unsafe_or_fraud_risk', expectedVersion: review.version + 1 });
    const approved = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-valid-708')
      .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version });
    const invalidState = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-invalid-state-708')
      .send({ decision: 'reject', reasonCode: 'unsafe_or_fraud_risk', expectedVersion: review.version + 1 });
    const conflictingKey = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-valid-708')
      .send({ decision: 'reject', reasonCode: 'unsafe_or_fraud_risk', expectedVersion: review.version });

    expect(invalidReason.status).toBe(400);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(approved.status).toBe(200);
    expect(invalidState.status).toBe(409);
    expect(invalidState.body.error.code).toBe('STATE_CONFLICT');
    expect(conflictingKey.status).toBe(409);
    expect(conflictingKey.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('replays identical decisions and prevents concurrent moderators from both deciding', async () => {
    const context = await createReviewTestApp();
    const review = await createManualReviewListing(context, '709');

    const body = { decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version };
    const first = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-replay-709')
      .send(body);
    const replay = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-replay-709')
      .send(body);

    const otherReview = await createManualReviewListing(context, '710');
    const [moderatorDecision, adminDecision] = await Promise.all([
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${otherReview.listingId}/decisions`)
        .set('Authorization', moderatorToken)
        .set('Idempotency-Key', 'review-race-a-710')
        .send({ decision: 'approve', reasonCode: 'meets_policy', expectedVersion: otherReview.version }),
      request(context.app)
        .post(`/api/v1/admin/listing-reviews/${otherReview.listingId}/decisions`)
        .set('Authorization', adminToken)
        .set('Idempotency-Key', 'review-race-b-710')
        .send({ decision: 'reject', reasonCode: 'unsafe_or_fraud_risk', expectedVersion: otherReview.version }),
    ]);

    expect(first.status).toBe(200);
    expect(replay.body.data).toEqual(first.body.data);
    expect([moderatorDecision.status, adminDecision.status].sort()).toEqual([200, 409]);
  });

  it('returns retryable in-progress for an identical same-key decision that has not stored a result yet', async () => {
    const context = await createReviewTestApp();
    const review = await createManualReviewListing(context, '716');
    const body = { decision: 'approve', reasonCode: 'meets_policy', expectedVersion: review.version };
    context.listings.addInProgressReviewDecisionForTest({
      actorId: context.moderatorId,
      listingId: review.listingId,
      idempotencyKey: 'review-in-progress-716',
      requestFingerprint: reviewDecisionFingerprint({
        actorId: context.moderatorId,
        listingId: review.listingId,
        body,
      }),
    });

    const response = await request(context.app)
      .post(`/api/v1/admin/listing-reviews/${review.listingId}/decisions`)
      .set('Authorization', moderatorToken)
      .set('Idempotency-Key', 'review-in-progress-716')
      .send(body);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REQUEST_IN_PROGRESS');
    expect(context.listings.listAuditEventsForTest(review.listingId)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'moderation_decision_applied' })]),
    );
  });
});
