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
        LISTING_FINGERPRINT_PEPPER: 'fingerprint-pepper-for-staging',
      }).success,
    ).toBe(false));
  it('rejects incomplete Cloudinary config in production', () =>
    expect(
      environmentSchema.safeParse({
        ...base,
        APP_ENV: 'production',
        AUTH_PROVIDER: 'firebase',
        DEV_AUTH_ENABLED: 'false',
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'c',
        FIREBASE_PRIVATE_KEY: 'k',
        PHONE_HASH_PEPPER: 'phone-pepper-for-production',
        LISTING_FINGERPRINT_PEPPER: 'fingerprint-pepper-for-production',
      }).success,
    ).toBe(false));
  it('rejects mismatched listing declaration version and text', () =>
    expect(
      environmentSchema.safeParse({
        ...base,
        LISTING_DECLARATION_VERSION: 'listing-declaration-2026-09-17',
        LISTING_DECLARATION_TEXT: 'different declaration text',
      }).success,
    ).toBe(false));
  it('requires listing fingerprint pepper in staging and production', () =>
    expect(
      environmentSchema.safeParse({
        ...base,
        APP_ENV: 'staging',
        AUTH_PROVIDER: 'firebase',
        FIREBASE_PROJECT_ID: 'p',
        FIREBASE_CLIENT_EMAIL: 'c',
        FIREBASE_PRIVATE_KEY: 'k',
        CLOUDINARY_CLOUD_NAME: 'cloud',
        CLOUDINARY_API_KEY: 'key',
        CLOUDINARY_API_SECRET: 'secret',
      }).success,
    ).toBe(false));
});
