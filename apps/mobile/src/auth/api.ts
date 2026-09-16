import type { ConsentType, Locale, SelfSelectableRole, UserDto } from '@rental/contracts';

type PlatformName = 'android' | 'ios' | 'web' | 'unknown';

export interface DeviceInfo {
  deviceId: string;
  platform: PlatformName;
}

export interface SessionEnvelope {
  user: UserDto;
  permissions: string[];
  requiredConsents: { consentType: ConsentType; version: string }[];
  remoteConfig: { legalVersions: { terms: string; privacy: string; age: string } };
}

const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

export const startOtp = async (phoneNumber: string, device: DeviceInfo) =>
  apiFetch<{ requestId: string; resendAvailableAt: string; fictionalTestNumber: boolean }>('/auth/otp/start', {
    method: 'POST',
    body: JSON.stringify({ phoneNumber, device })
  });

export const createSession = async (identityToken: string, input: { language: Locale; activeRole: SelfSelectableRole; device: DeviceInfo }) =>
  apiFetch<SessionEnvelope>('/session', {
    method: 'POST',
    token: identityToken,
    body: JSON.stringify(input)
  });

export const recordConsent = async (
  identityToken: string,
  input: { consentType: ConsentType; version: string; granted: boolean; language: Locale; source: 'mobile_onboarding' | 'mobile_settings' }
) =>
  apiFetch<{ consentRecord: unknown }>('/privacy/consents', {
    method: 'POST',
    token: identityToken,
    body: JSON.stringify(input)
  });

export const recordAgeDeclaration = async (identityToken: string, consentVersion: string) =>
  apiFetch<{ user: UserDto }>('/me/age-declaration', {
    method: 'POST',
    token: identityToken,
    body: JSON.stringify({ confirmed18: true, consentVersion })
  });

export const switchRole = async (identityToken: string, activeRole: SelfSelectableRole) =>
  apiFetch<{ user: UserDto }>('/me/role', {
    method: 'POST',
    token: identityToken,
    body: JSON.stringify({ activeRole })
  });

export const requestAccountDeletion = async (identityToken: string, reason?: string) =>
  apiFetch<{ dataRequest: { id: string; status: string; dueAt: string } }>('/me', {
    method: 'DELETE',
    token: identityToken,
    idempotencyKey: `mobile-delete-${Date.now()}`,
    body: JSON.stringify({ confirmationCode: 'DELETE', reason })
  });

const apiFetch = async <T>(path: string, init: { method: string; token?: string; body?: string; idempotencyKey?: string }) => {
  if (!apiBaseUrl) throw new Error('EXPO_PUBLIC_API_BASE_URL is required');
  const requestInit: RequestInit = {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {})
    }
  };
  if (init.body) requestInit.body = init.body;
  const response = await fetch(`${apiBaseUrl}${path}`, requestInit);
  const payload = (await response.json()) as { ok: true; data: T } | { ok: false; error: { message: string } };
  if (!payload.ok) throw new Error(payload.error.message);
  return payload.data;
};
