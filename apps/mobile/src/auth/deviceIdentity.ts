import * as SecureStore from 'expo-secure-store';
import type { DeviceInfo } from './api';

const installationIdKey = 'device.installationId';

type PlatformName = DeviceInfo['platform'];

export const loadDeviceInfo = async (
  platform: PlatformName,
  env: {
    appEnv?: string;
    devDeviceId?: string;
    randomUUID?: () => string;
  } = {},
): Promise<DeviceInfo> => ({
  platform,
  deviceId: await loadInstallationDeviceId(env),
});

export const loadInstallationDeviceId = async (
  env: {
    appEnv?: string;
    devDeviceId?: string;
    randomUUID?: () => string;
  } = {},
) => {
  if (env.appEnv !== 'production' && env.devDeviceId?.trim()) {
    return env.devDeviceId.trim();
  }
  const existing = await SecureStore.getItemAsync(installationIdKey);
  if (existing) return existing;
  const next = `install-${createRandomId(env.randomUUID)}`;
  await SecureStore.setItemAsync(installationIdKey, next);
  return next;
};

const createRandomId = (randomUUID = defaultRandomUUID) => randomUUID().replaceAll('-', '');

const defaultRandomUUID = () => {
  const cryptoRandomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (cryptoRandomUUID) return cryptoRandomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
};
