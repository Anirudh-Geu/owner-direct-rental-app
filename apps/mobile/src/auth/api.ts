import type { ConsentType, ErrorCode, Locale, SelfSelectableRole, UserDto } from '@rental/contracts';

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

export class ApiRequestError extends Error {
  readonly code: ErrorCode;
  readonly correlationId: string | undefined;
  readonly details: unknown | undefined;
  readonly status: number;

  constructor(input: {
    code: ErrorCode;
    message: string;
    status: number;
    correlationId?: string;
    details?: unknown;
  }) {
    super(input.message);
    this.name = 'ApiRequestError';
    this.code = input.code;
    this.status = input.status;
    this.correlationId = input.correlationId;
    this.details = input.details;
  }
}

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

export const isAuthenticationError = (error: unknown) =>
  error instanceof ApiRequestError && (error.code === 'AUTH_REQUIRED' || error.code === 'TOKEN_INVALID');

export const apiFetch = async <T>(
  path: string,
  init: {
    method: string;
    token?: string;
    body?: string;
    idempotencyKey?: string;
    headers?: Record<string, string>;
  },
) => {
  if (!apiBaseUrl) throw new Error('EXPO_PUBLIC_API_BASE_URL is required');
  const requestInit: RequestInit = {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
      ...init.headers
    }
  };
  if (init.body) requestInit.body = init.body;
  const response = await fetch(`${apiBaseUrl}${path}`, requestInit);
  const payload = (await response.json()) as
    | { ok: true; data: T }
    | {
        ok: false;
        error: { code: ErrorCode; message: string; details?: unknown; correlationId?: string };
      };
  if (!payload.ok) {
    const errorInput = {
      code: payload.error.code,
      message: payload.error.message,
      status: response.status,
      ...(payload.error.correlationId ? { correlationId: payload.error.correlationId } : {}),
      ...('details' in payload.error ? { details: payload.error.details } : {})
    };
    throw new ApiRequestError(errorInput);
  }
  return payload.data;
};
