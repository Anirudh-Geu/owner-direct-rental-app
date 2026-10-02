import { parseEnvironment } from '@rental/config';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryListingRepository } from '../listings/memoryRepository.js';
import { InMemoryMediaRepository } from '../media/memoryRepository.js';
import { InMemoryInteractionsRepository } from './memoryRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Test',
  MONGODB_URI: 'mongodb://unused',
  CORS_ORIGINS: 'http://localhost',
  AUTH_PROVIDER: 'development',
  DEV_AUTH_ENABLED: 'true',
  LOG_LEVEL: 'fatal',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '1000',
  OTP_PHONE_MAX_PER_WINDOW: '20',
  OTP_DEVICE_MAX_PER_WINDOW: '20',
  OTP_IP_MAX_PER_WINDOW: '20',
  OTP_RESEND_COOLDOWN_MS: '1',
  SAFETY_WARNING_TEXT: 'Configured safety warning.',
});

const setup = () => {
  const authRepository = new InMemoryAuthRepository();
  const listings = new InMemoryListingRepository();
  const interactions = new InMemoryInteractionsRepository();
  const app = createApp(
    env,
    new DevelopmentAuthenticationProvider('test', true),
    authRepository,
    listings,
    new InMemoryMediaRepository(),
    undefined,
    undefined,
    interactions,
  );
  return { app, listings };
};

const signIn = async (
  app: ReturnType<typeof createApp>,
  input: { uid: string; role: 'seeker' | 'owner' | 'pg_manager'; phone: string; age?: boolean },
) => {
  const auth = `Bearer dev:${input.uid}:${input.role}:${input.phone}`;
  const session = await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole: input.role,
      device: { deviceId: `device-${input.uid}`, platform: 'android' },
    });
  expect(session.status).toBe(200);
  if (input.age !== false) {
    const age = await request(app)
      .post('/api/v1/me/age-declaration')
      .set('Authorization', auth)
      .send({ confirmed18: true, consentVersion: 'age-v1' });
    expect(age.status).toBe(200);
  }
  return { auth, userId: session.body.data.user.id as string };
};

const createLiveListing = async (listings: InMemoryListingRepository, ownerId: string) =>
  listings.createListing({
    ownerId,
    category: 'flat',
    publisherRole: 'property_owner',
    status: 'live',
    version: 1,
    draft: {
      title: 'Live flat near campus',
      description: 'Clean flat for students',
      location: {
        address: {
          addressLine1: 'Private line',
          city: 'Dehradun',
          locality: 'Clement Town',
          state: 'Uttarakhand',
        },
        publicLocationLabel: 'Near campus',
        approximateGeo: { latitude: 30.27, longitude: 78.0, precision: 'approximate' },
      },
      cost: { baseRentRupees: 12000, depositRupees: 12000, electricityMethod: 'metered' },
      details: { availabilityDate: new Date('2026-11-01T00:00:00.000Z').toISOString() },
      amenities: ['wifi'],
      zeroBrokerageClaimed: true,
    },
    liveAt: new Date('2026-10-01T00:00:00.000Z'),
  });

describe('Phase 6 interactions API', () => {
  it('creates and accepts contact requests without exposing private address details', async () => {
    const { app, listings } = setup();
    const owner = await signIn(app, { uid: 'owner-contact', role: 'owner', phone: '+15555553001' });
    const seeker = await signIn(app, {
      uid: 'seeker-contact',
      role: 'seeker',
      phone: '+15555553002',
    });
    const listing = await createLiveListing(listings, owner.userId);

    const contact = await request(app)
      .post('/api/v1/contact-requests')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id, message: 'I am interested.', requestPhoneReveal: true });
    expect(contact.status).toBe(201);
    expect(contact.body.data.contactRequest).toMatchObject({
      propertyId: listing.id,
      seekerId: seeker.userId,
      ownerId: owner.userId,
      status: 'pending',
      phoneRevealApproved: false,
      exactAddressShared: false,
      safetyWarning: 'Configured safety warning.',
    });
    expect(JSON.stringify(contact.body)).not.toContain('Private line');

    const accepted = await request(app)
      .patch(`/api/v1/contact-requests/${contact.body.data.contactRequest.id}/accept`)
      .set('Authorization', owner.auth)
      .send({ sharePhone: true, shareExactAddress: true, responseMessage: 'Please chat here.' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.contactRequest.phoneRevealApproved).toBe(true);
    expect(accepted.body.data.contactRequest.exactAddressShared).toBe(true);
    expect(accepted.body.data.conversation.id).toBeTruthy();

    const dashboard = await request(app)
      .get('/api/v1/listings/owner-dashboard')
      .set('Authorization', owner.auth);
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.metrics.contactRequests).toBe(1);
    expect(dashboard.body.data.leads[0]).toMatchObject({
      propertyId: listing.id,
      contactRequests: 1,
    });
  });

  it('supports chat quick questions and records advance-payment risk signals', async () => {
    const { app, listings } = setup();
    const owner = await signIn(app, { uid: 'owner-chat', role: 'owner', phone: '+15555553003' });
    const seeker = await signIn(app, { uid: 'seeker-chat', role: 'seeker', phone: '+15555553004' });
    const listing = await createLiveListing(listings, owner.userId);

    const created = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id, initialMessage: 'Hello' });
    expect(created.status).toBe(201);
    const conversationId = created.body.data.conversation.id;

    const quick = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', seeker.auth)
      .send({ type: 'quick_question', quickQuestionKey: 'complete_monthly_cost' });
    expect(quick.status).toBe(201);
    expect(quick.body.data.message.quickQuestionKey).toBe('complete_monthly_cost');

    const risky = await request(app)
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', owner.auth)
      .send({ type: 'text', text: 'Please pay advance by UPI before visit.' });
    expect(risky.status).toBe(201);
    expect(risky.body.data.message.advancePaymentDemand).toBe(true);

    const listed = await request(app)
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', seeker.auth);
    expect(listed.status).toBe(200);
    expect(listed.body.data.messages).toHaveLength(3);
  });

  it('prevents blocked users from creating contact requests or sending messages', async () => {
    const { app, listings } = setup();
    const owner = await signIn(app, { uid: 'owner-block', role: 'owner', phone: '+15555553005' });
    const seeker = await signIn(app, {
      uid: 'seeker-block',
      role: 'seeker',
      phone: '+15555553006',
    });
    const listing = await createLiveListing(listings, owner.userId);

    const conversation = await request(app)
      .post('/api/v1/conversations')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id, initialMessage: 'Hello' });
    expect(conversation.status).toBe(201);

    const block = await request(app)
      .post('/api/v1/blocks')
      .set('Authorization', owner.auth)
      .send({ blockedUserId: seeker.userId, reason: 'Not a fit' });
    expect(block.status).toBe(201);

    const contact = await request(app)
      .post('/api/v1/contact-requests')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id });
    expect(contact.status).toBe(403);
    expect(contact.body.error.code).toBe('BLOCKED');

    const message = await request(app)
      .post(`/api/v1/conversations/${conversation.body.data.conversation.id}/messages`)
      .set('Authorization', seeker.auth)
      .send({ type: 'text', text: 'Can you reply?' });
    expect(message.status).toBe(409);
    expect(message.body.error.code).toBe('STATE_CONFLICT');
  });

  it('handles visit requests and requires idempotency keys for decisions', async () => {
    const { app, listings } = setup();
    const owner = await signIn(app, { uid: 'owner-visit', role: 'owner', phone: '+15555553007' });
    const seeker = await signIn(app, {
      uid: 'seeker-visit',
      role: 'seeker',
      phone: '+15555553008',
    });
    const listing = await createLiveListing(listings, owner.userId);
    const window = {
      startsAt: '2026-11-05T10:00:00.000Z',
      endsAt: '2026-11-05T11:00:00.000Z',
    };

    const visit = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id, dateWindows: [window], visitorCount: 2 });
    expect(visit.status).toBe(201);

    const missingKey = await request(app)
      .patch(`/api/v1/visits/${visit.body.data.visit.id}/accept`)
      .set('Authorization', owner.auth)
      .send({ finalTime: window });
    expect(missingKey.status).toBe(400);

    const accepted = await request(app)
      .patch(`/api/v1/visits/${visit.body.data.visit.id}/accept`)
      .set('Authorization', owner.auth)
      .set('Idempotency-Key', 'visit-accept-1')
      .send({ finalTime: window });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.visit.status).toBe('accepted');

    const completed = await request(app)
      .patch(`/api/v1/visits/${visit.body.data.visit.id}/complete`)
      .set('Authorization', seeker.auth)
      .set('Idempotency-Key', 'visit-complete-1')
      .send({ completedAt: '2026-11-05T11:15:00.000Z' });
    expect(completed.status).toBe(200);
    expect(completed.body.data.visit.status).toBe('completed');

    const outcome = await request(app)
      .post(`/api/v1/visits/${visit.body.data.visit.id}/outcome`)
      .set('Authorization', seeker.auth)
      .set('Idempotency-Key', 'visit-outcome-1')
      .send({ outcome: 'considering' });
    expect(outcome.status).toBe(200);
    expect(outcome.body.data.visit.outcome).toBe('considering');
  });

  it('requires age declaration before seeker contact', async () => {
    const { app, listings } = setup();
    const owner = await signIn(app, { uid: 'owner-age', role: 'owner', phone: '+15555553009' });
    const seeker = await signIn(app, {
      uid: 'seeker-age',
      role: 'seeker',
      phone: '+15555553010',
      age: false,
    });
    const listing = await createLiveListing(listings, owner.userId);

    const response = await request(app)
      .post('/api/v1/contact-requests')
      .set('Authorization', seeker.auth)
      .send({ propertyId: listing.id });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('AGE_DECLARATION_REQUIRED');
  });
});
