import { describe, expect, it } from 'vitest';
import type { UserDto } from '@rental/contracts';
import {
  adminInstallationStorageKey,
  adminSessionStorageKey,
  createSingleFlightGuard,
  getOrCreateInstallationId,
  hasModerationRead,
  isAuthExpiryError,
  isConflictError,
  loadAdminSession,
  queueViewState,
  saveAdminSession,
  type AdminSession,
} from './adminSession.js';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
};

const user: UserDto = {
  id: 'staff-1',
  phoneVerified: true,
  roles: ['moderator'],
  activeRole: 'seeker',
  language: 'en',
  age18Declared: true,
  status: 'active',
  memberSince: '2026-09-21T00:00:00.000Z',
};

const session = (permissions: string[] = ['moderation:read']): AdminSession => ({
  token: 'Bearer staff-token',
  user,
  permissions,
});

describe('admin session and device identity helpers', () => {
  it('stores privileged staff sessions only in the selected session-scoped storage', () => {
    const sessionScoped = memoryStorage();
    const persistent = memoryStorage();

    saveAdminSession(sessionScoped, session());

    expect(loadAdminSession(sessionScoped)?.token).toBe('Bearer staff-token');
    expect(persistent.getItem(adminSessionStorageKey)).toBeNull();

    saveAdminSession(sessionScoped, null);
    expect(loadAdminSession(sessionScoped)).toBeNull();
  });

  it('removes malformed privileged session payloads before returning null', () => {
    const sessionScoped = memoryStorage();
    sessionScoped.setItem(adminSessionStorageKey, '{not-json');

    expect(loadAdminSession(sessionScoped)).toBeNull();
    expect(sessionScoped.getItem(adminSessionStorageKey)).toBeNull();
  });

  it('persists and reuses only a non-secret per-browser installation UUID', () => {
    const persistent = memoryStorage();
    const generated = '11111111-2222-4333-8444-555555555555';

    expect(getOrCreateInstallationId(persistent, () => generated)).toBe(generated);
    expect(getOrCreateInstallationId(persistent, () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBe(
      generated,
    );
    expect(persistent.getItem(adminInstallationStorageKey)).toBe(generated);
  });

  it('identifies permission-denied, loading, empty, error, and ready states', () => {
    expect(hasModerationRead(session([]))).toBe(false);
    expect(queueViewState({ loading: true, error: null, itemCount: 0 })).toBe('loading');
    expect(queueViewState({ loading: false, error: { code: 'x', message: 'failed' }, itemCount: 0 })).toBe(
      'error',
    );
    expect(queueViewState({ loading: false, error: null, itemCount: 0 })).toBe('empty');
    expect(queueViewState({ loading: false, error: null, itemCount: 2 })).toBe('ready');
  });

  it('prevents synchronous double submission until the in-flight action finishes', () => {
    const guard = createSingleFlightGuard();

    expect(guard.tryStart()).toBe(true);
    expect(guard.tryStart()).toBe(false);
    guard.finish();
    expect(guard.tryStart()).toBe(true);
  });

  it('classifies stale-version conflicts and authentication expiry for UI recovery', () => {
    expect(isConflictError({ code: 'VERSION_CONFLICT', message: 'stale' })).toBe(true);
    expect(isConflictError({ code: 'STATE_CONFLICT', message: 'state changed' })).toBe(true);
    expect(isAuthExpiryError({ code: 'TOKEN_INVALID', message: 'expired' })).toBe(true);
    expect(isAuthExpiryError({ code: 'AUTH_REQUIRED', message: 'missing' })).toBe(true);
  });
});
