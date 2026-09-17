import { describe, expect, it } from 'vitest';
import { environmentSchema } from './index.js';
const base = {
  APP_ENV: 'test',
  APP_NAME: 'Test',
  MONGODB_URI: 'mongodb://localhost/test',
  CORS_ORIGINS: 'http://localhost',
  AUTH_PROVIDER: 'development',
  DEV_AUTH_ENABLED: 'true',
};
describe('environment', () => {
  it('parses safe test config', () => expect(environmentSchema.parse(base).APP_ENV).toBe('test'));
  it('rejects development auth in production', () =>
    expect(environmentSchema.safeParse({ ...base, APP_ENV: 'production' }).success).toBe(false));
  it('rejects incomplete Cloudinary config in staging', () =>
    expect(
      environmentSchema.safeParse({
        ...base,
        APP_ENV: 'staging',
        AUTH_PROVIDER: 'firebase',
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'c',
        FIREBASE_PRIVATE_KEY: 'k',
      }).success,
    ).toBe(false));
});
