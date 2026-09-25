import { parseEnvironment } from '@rental/config';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { DevelopmentAuthenticationProvider } from './auth/development.js';
import { InMemoryAuthRepository } from './auth/memoryRepository.js';
import type { AuthRepository, StoredUser } from './auth/repository.js';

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
  OTP_PHONE_MAX_PER_WINDOW: '2',
  OTP_DEVICE_MAX_PER_WINDOW: '10',
  OTP_IP_MAX_PER_WINDOW: '10',
  OTP_RESEND_COOLDOWN_MS: '1',
  FIREBASE_FICTIONAL_TEST_NUMBERS: '+15555550100',
});
const app = createApp(
  env,
  new DevelopmentAuthenticationProvider('test', true),
  new InMemoryAuthRepository(),
);

class LegacyConsentRepository extends InMemoryAuthRepository {
  private user: StoredUser = {
    id: 'legacy-user-id',
    providerUid: 'legacy-user',
    phoneVerifiedAt: new Date('2026-09-13T00:00:00.000Z'),
    roles: ['seeker'],
    activeRole: 'seeker',
    language: 'en',
    status: 'active',
    memberSince: new Date('2026-09-13T00:00:00.000Z'),
    preferences: { marketingConsent: false, analyticsOptIn: false },
  } as StoredUser;

  async findUserByProviderUid(providerUid: string) {
    return providerUid === this.user.providerUid ? this.user : null;
  }

  async findUserById(userId: string) {
    return userId === this.user.id ? this.user : null;
  }

  async updateUser(userId: string, patch: Parameters<AuthRepository['updateUser']>[1]) {
    if (userId !== this.user.id) throw new Error('User not found');
    this.user = { ...this.user, ...patch };
    return this.user;
  }
}

describe('API foundation', () => {
  it('returns health envelope', async () => {
    const r = await request(app).get('/api/v1/health');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, data: { status: 'ok' } });
    expect(r.headers['x-correlation-id']).toBeTruthy();
  });

  it('returns machine-readable errors', async () => {
    const r = await request(app).get('/missing');
    expect(r.status).toBe(404);
    expect(r.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(r.body.error.correlationId).toBeTruthy();
  });

  it('authenticates development token and creates a profile', async () => {
    const r = await request(app)
      .get('/api/v1/auth-check')
      .set('Authorization', 'Bearer dev:u1:seeker:+15555550100');
    expect(r.status).toBe(200);
    expect(r.body.data.userId).toBeTruthy();
  });

  it('rejects bad tokens', async () => {
    const r = await request(app).get('/api/v1/auth-check').set('Authorization', 'Bearer bad');
    expect(r.body.error.code).toBe('TOKEN_INVALID');
  });

  it('rejects malformed bearer authorization headers before token verification', async () => {
    const r = await request(app)
      .post('/api/v1/session')
      .set('Authorization', 'Bearer [object Object]')
      .send({ device: { deviceId: 'device-bad-header', platform: 'android' } });
    expect(r.status).toBe(401);
    expect(r.body.error).toMatchObject({
      code: 'TOKEN_INVALID',
      message: 'Authentication token is invalid',
    });
    expect(r.body.error.details).toBeUndefined();
    expect(r.body.error.correlationId).toBeTruthy();
  });
});

describe('Phase 2 auth and onboarding', () => {
  it('starts OTP only after abuse checks and marks fictional Firebase test numbers', async () => {
    const r = await request(app)
      .post('/api/v1/auth/otp/start')
      .send({
        phoneNumber: '+15555550100',
        device: { deviceId: 'device-one', platform: 'android' },
      });
    expect(r.status).toBe(200);
    expect(r.body.data.fictionalTestNumber).toBe(true);
    expect(r.body.data.resendAvailableAt).toBeTruthy();
  });

  it('locks out repeated OTP requests per phone hash', async () => {
    const payload = {
      phoneNumber: '+15555550101',
      device: { deviceId: 'device-two', platform: 'ios' },
    };
    await request(app).post('/api/v1/auth/otp/start').send(payload);
    await request(app).post('/api/v1/auth/otp/start').send(payload);
    const blocked = await request(app).post('/api/v1/auth/otp/start').send(payload);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('creates sessions, switches allowed roles, records age and consent', async () => {
    const auth = 'Bearer dev:u2:seeker:+15555550102';
    const session = await request(app)
      .post('/api/v1/session')
      .set('Authorization', auth)
      .send({
        language: 'hi',
        activeRole: 'owner',
        device: { deviceId: 'device-three', platform: 'android' },
      });
    expect(session.status).toBe(200);
    expect(session.body.data.user.activeRole).toBe('owner');
    expect(session.body.data.user.roles).toContain('owner');
    expect(
      session.body.data.requiredConsents.map((item: { consentType: string }) => item.consentType),
    ).toContain('terms');

    const age = await request(app)
      .post('/api/v1/me/age-declaration')
      .set('Authorization', auth)
      .send({ confirmed18: true, consentVersion: 'age-v1' });
    expect(age.body.data.user.age18Declared).toBe(true);

    const consent = await request(app)
      .post('/api/v1/privacy/consents')
      .set('Authorization', auth)
      .send({
        consentType: 'privacy',
        version: 'privacy-v1',
        granted: true,
        language: 'hi',
        source: 'mobile_onboarding',
      });
    expect(consent.status).toBe(200);
    expect(consent.body.data.consentRecord.consentType).toBe('privacy');
  });

  it('returns required consents for existing users missing consentVersions', async () => {
    const legacyApp = createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new LegacyConsentRepository(),
    );
    const session = await request(legacyApp)
      .post('/api/v1/session')
      .set('Authorization', 'Bearer dev:legacy-user:seeker:+15555550105')
      .send({ device: { deviceId: 'legacy-device', platform: 'android' } });

    expect(session.status).toBe(200);
    expect(session.body.data.requiredConsents).toEqual([
      { consentType: 'terms', version: env.LEGAL_TERMS_VERSION },
      { consentType: 'privacy', version: env.LEGAL_PRIVACY_VERSION },
    ]);
  });

  it('rejects roles that are not self-selectable', async () => {
    const r = await request(app)
      .post('/api/v1/me/role')
      .set('Authorization', 'Bearer dev:u3:moderator:+15555550103')
      .send({ activeRole: 'moderator' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('requires idempotency but not age declaration before account deletion baseline', async () => {
    const auth = 'Bearer dev:u4:seeker:+15555550104';
    await request(app)
      .post('/api/v1/session')
      .set('Authorization', auth)
      .send({ device: { deviceId: 'device-four', platform: 'web' } });
    const missingConfirmation = await request(app)
      .delete('/api/v1/me')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-u4-missing-confirmation')
      .send({});
    expect(missingConfirmation.status).toBe(400);

    const missingKey = await request(app)
      .delete('/api/v1/me')
      .set('Authorization', auth)
      .send({ confirmationCode: 'DELETE' });
    expect(missingKey.status).toBe(400);

    const deletion = await request(app)
      .delete('/api/v1/me')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-u4')
      .send({ confirmationCode: 'DELETE' });
    expect(deletion.status).toBe(200);
    expect(deletion.body.data.dataRequest.status).toBe('authenticated');
    const retry = await request(app)
      .delete('/api/v1/me')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-u4')
      .send({ confirmationCode: 'DELETE' });
    expect(retry.status).toBe(200);
    expect(retry.body.data.dataRequest.id).toBe(deletion.body.data.dataRequest.id);
  });
});
