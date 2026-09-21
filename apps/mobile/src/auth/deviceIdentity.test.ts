import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
  setItemAsync: vi.fn((key: string, value: string) => {
    store.set(key, value);
    return Promise.resolve();
  }),
}));

describe('device identity', () => {
  beforeEach(() => {
    store.clear();
  });

  it('uses the configured development device id outside production', async () => {
    const { loadInstallationDeviceId } = await import('./deviceIdentity');

    await expect(
      loadInstallationDeviceId({
        appEnv: 'development',
        devDeviceId: 'local-development-device',
        randomUUID: () => 'unused',
      }),
    ).resolves.toBe('local-development-device');
  });

  it('creates and reuses a stable random installation id in production', async () => {
    const { loadInstallationDeviceId } = await import('./deviceIdentity');

    const first = await loadInstallationDeviceId({
      appEnv: 'production',
      devDeviceId: 'local-development-device',
      randomUUID: () => '11111111-2222-4333-8444-555555555555',
    });
    const second = await loadInstallationDeviceId({
      appEnv: 'production',
      devDeviceId: 'local-development-device',
      randomUUID: () => 'different',
    });

    expect(first).toBe('install-11111111222243338444555555555555');
    expect(second).toBe(first);
  });
});
