import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jsonResponse = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

describe('mobile auth API client', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.test/api/v1';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the Firebase ID token string as the bearer token when creating a session', async () => {
    const fetchMock = vi.fn(() =>
      jsonResponse({
        ok: true,
        data: {
          user: {
            id: 'user-1',
            activeRole: 'seeker',
            roles: ['seeker'],
            language: 'en',
            phoneVerified: true,
            age18Declared: false,
            memberSince: '2026-09-24T00:00:00.000Z',
            preferences: { marketingConsent: false, analyticsOptIn: false },
          },
          permissions: ['profile:read'],
          requiredConsents: [],
          remoteConfig: {
            legalVersions: { terms: 'terms-v1', privacy: 'privacy-v1', age: 'age-v1' },
          },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { createSession } = await import('./api');

    await createSession('firebase-id-token-string', {
      language: 'en',
      activeRole: 'seeker',
      device: { deviceId: 'physical-android-device', platform: 'android' },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/session',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer firebase-id-token-string',
        }),
        body: JSON.stringify({
          language: 'en',
          activeRole: 'seeker',
          device: { deviceId: 'physical-android-device', platform: 'android' },
        }),
      }),
    );
  });
});
