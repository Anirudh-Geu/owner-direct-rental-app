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
  APP_NAME: 'Submission Test',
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

const createSubmissionTestApp = () => {
  const media = new InMemoryMediaRepository();
  const listings = new InMemoryListingRepository(media);
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listings,
      media,
    ),
    listings,
    media,
  };
};

const token = (id: string, role: 'owner' | 'pg_manager' | 'seeker' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555777${id.padStart(4, '0')}`;

const activate = async (
  app: ReturnType<typeof createSubmissionTestApp>['app'],
  auth: string,
  activeRole: 'owner' | 'pg_manager' | 'seeker' = 'owner',
) => {
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `submission-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
  return session.body.data.user.id as string;
};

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

const createDraft = async (
  context: ReturnType<typeof createSubmissionTestApp>,
  auth: string,
  body: object = completeFlatDraft(),
) => {
  const response = await request(context.app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send(body);
  expect(response.status).toBe(201);
  return response.body.data.listing as { id: string; version: number };
};

const attachRequiredPhotos = async (
  context: ReturnType<typeof createSubmissionTestApp>,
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

const submitBody = (version: number, declarationTextVersion = env.LISTING_DECLARATION_VERSION) => ({
  version,
  declarationAccepted: true,
  declarationTextVersion,
  termsAccepted: true,
});

describe('Phase 3C listing submission API', () => {
  it('publishes a low-risk complete draft', async () => {
    const context = createSubmissionTestApp();
    const auth = token('801');
    const ownerId = await activate(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-live-801')
      .send(submitBody(draft.version));

    expect(submitted.status).toBe(200);
    expect(submitted.body.data.submission).toMatchObject({
      listingId: draft.id,
      status: 'live',
      version: 2,
      manualReviewRequired: false,
      reasonCodes: [],
    });
  });

  it('routes suspicious deterministic results to manual review', async () => {
    const context = createSubmissionTestApp();
    const auth = token('802');
    const ownerId = await activate(context.app, auth);
    const draft = await createDraft(context, auth, completeFlatDraft('Call 9999999999 for flat'));
    await attachRequiredPhotos(context, ownerId, draft.id);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-review-802')
      .send(submitBody(draft.version));

    expect(submitted.status).toBe(200);
    expect(submitted.body.data.submission).toMatchObject({
      status: 'manual_review',
      manualReviewRequired: true,
    });
    expect(submitted.body.data.submission.reasonCodes).toContain('contact_info_in_text');
  });

  it('keeps incomplete drafts in draft state with validation reasons', async () => {
    const context = createSubmissionTestApp();
    const auth = token('803');
    await activate(context.app, auth);
    const draft = await createDraft(context, auth, { category: 'flat' });

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-incomplete-803')
      .send(submitBody(draft.version));
    const fetched = await request(context.app).get(`/api/v1/listings/${draft.id}`).set('Authorization', auth);

    expect(submitted.status).toBe(400);
    expect(submitted.body.error.details.status).toBe('draft');
    expect(submitted.body.error.details.reasonCodes).toContain('required_fields_missing');
    expect(fetched.body.data.listing.status).toBe('draft');
  });

  it('rejects missing required guided photos', async () => {
    const context = createSubmissionTestApp();
    const auth = token('804');
    await activate(context.app, auth);
    const draft = await createDraft(context, auth);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-no-photos-804')
      .send(submitBody(draft.version));

    expect(submitted.status).toBe(400);
    expect(submitted.body.error.details.reasonCodes).toContain('required_photos_missing');
  });

  it('rejects missing or outdated declaration acceptance', async () => {
    const context = createSubmissionTestApp();
    const auth = token('805');
    const ownerId = await activate(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const missingAcceptance = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-missing-declaration-805')
      .send({ version: draft.version, declarationTextVersion: env.LISTING_DECLARATION_VERSION });
    const outdated = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-outdated-declaration-805')
      .send(submitBody(draft.version, 'old-declaration'));

    expect(missingAcceptance.status).toBe(400);
    expect(outdated.status).toBe(400);
  });

  it('rejects unauthenticated callers, seekers, cross-owner access, stale versions, and invalid states', async () => {
    const context = createSubmissionTestApp();
    const owner = token('806');
    const seeker = token('807', 'seeker');
    const otherOwner = token('808');
    const ownerId = await activate(context.app, owner);
    await activate(context.app, seeker, 'seeker');
    await activate(context.app, otherOwner);
    const draft = await createDraft(context, owner);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const unauthenticated = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Idempotency-Key', 'submit-unauth-806')
      .send(submitBody(draft.version));
    const seekerSubmit = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', seeker)
      .set('Idempotency-Key', 'submit-seeker-807')
      .send(submitBody(draft.version));
    const crossOwner = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', otherOwner)
      .set('Idempotency-Key', 'submit-cross-808')
      .send(submitBody(draft.version));
    const stale = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', owner)
      .set('Idempotency-Key', 'submit-stale-806')
      .send(submitBody(draft.version + 1));
    const published = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', owner)
      .set('Idempotency-Key', 'submit-valid-806')
      .send(submitBody(draft.version));
    const invalidState = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', owner)
      .set('Idempotency-Key', 'submit-invalid-state-806')
      .send(submitBody(2));

    expect(unauthenticated.status).toBe(401);
    expect(seekerSubmit.status).toBe(403);
    expect(crossOwner.status).toBe(404);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(published.status).toBe(200);
    expect(invalidState.status).toBe(409);
    expect(invalidState.body.error.code).toBe('STATE_CONFLICT');
  });

  it('replays same-key submissions and rejects key reuse for a different request', async () => {
    const context = createSubmissionTestApp();
    const auth = token('809');
    const ownerId = await activate(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const first = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-replay-809')
      .send(submitBody(draft.version));
    const replay = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-replay-809')
      .send(submitBody(draft.version));
    const conflict = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-replay-809')
      .send(submitBody(2));

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(first.body.data);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('handles parallel same-key and different-key submissions without double publication', async () => {
    const context = createSubmissionTestApp();
    const auth = token('810');
    const ownerId = await activate(context.app, auth);
    const sameKeyDraft = await createDraft(context, auth, completeFlatDraft('Same key flat'));
    await attachRequiredPhotos(context, ownerId, sameKeyDraft.id);

    const sameKeyResponses = await Promise.all([
      request(context.app)
        .post(`/api/v1/listings/${sameKeyDraft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'submit-parallel-same-810')
        .send(submitBody(sameKeyDraft.version)),
      request(context.app)
        .post(`/api/v1/listings/${sameKeyDraft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'submit-parallel-same-810')
        .send(submitBody(sameKeyDraft.version)),
    ]);
    const sameKeyFetch = await request(context.app)
      .get(`/api/v1/listings/${sameKeyDraft.id}`)
      .set('Authorization', auth);

    const differentKeyDraft = await createDraft(context, auth, completeFlatDraft('Different key flat'));
    await attachRequiredPhotos(context, ownerId, differentKeyDraft.id);
    const differentKeyResponses = await Promise.all([
      request(context.app)
        .post(`/api/v1/listings/${differentKeyDraft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'submit-parallel-one-810')
        .send(submitBody(differentKeyDraft.version)),
      request(context.app)
        .post(`/api/v1/listings/${differentKeyDraft.id}/submit`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'submit-parallel-two-810')
        .send(submitBody(differentKeyDraft.version)),
    ]);

    expect(sameKeyResponses.every((response) => [200, 409].includes(response.status))).toBe(true);
    expect(sameKeyResponses.filter((response) => response.status === 200)).toHaveLength(2);
    expect(sameKeyFetch.body.data.listing).toMatchObject({ status: 'live', version: 2 });
    expect(differentKeyResponses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it('does not merge legitimate separate units at the same property', async () => {
    const context = createSubmissionTestApp();
    const auth = token('811');
    const ownerId = await activate(context.app, auth);
    const first = await createDraft(context, auth, completeFlatDraft('First floor flat'));
    await attachRequiredPhotos(context, ownerId, first.id);
    const secondBody = completeFlatDraft('Second floor flat');
    secondBody.details.floor = 3;
    const second = await createDraft(context, auth, secondBody);
    await attachRequiredPhotos(context, ownerId, second.id);

    const firstSubmit = await request(context.app)
      .post(`/api/v1/listings/${first.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-unit-one-811')
      .send(submitBody(first.version));
    const secondSubmit = await request(context.app)
      .post(`/api/v1/listings/${second.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-unit-two-811')
      .send(submitBody(second.version));

    expect(firstSubmit.status).toBe(200);
    expect(secondSubmit.status).toBe(200);
    expect(secondSubmit.body.data.submission.reasonCodes).not.toContain('duplicate_listing_signal');
  });

  it('keeps private internals out of owner-facing submission DTOs', async () => {
    const context = createSubmissionTestApp();
    const auth = token('812');
    const ownerId = await activate(context.app, auth);
    const draft = await createDraft(context, auth);
    await attachRequiredPhotos(context, ownerId, draft.id);

    const submitted = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/submit`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'submit-dto-812')
      .send(submitBody(draft.version));
    const serialized = JSON.stringify(submitted.body);

    expect(submitted.status).toBe(200);
    expect(serialized).not.toMatch(/fingerprint|evidence|addressLine1|ipHash|deviceHash/i);
  });
});
