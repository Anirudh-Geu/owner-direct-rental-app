import type { UserDto } from '@rental/contracts';

export type AdminSession = {
  token: string;
  user: UserDto;
  permissions: string[];
};

export type AdminApiError = { code: string; message: string; details?: unknown };

export const adminSessionStorageKey = 'rental-admin-session';
export const adminInstallationStorageKey = 'rental-admin-installation-id';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const loadAdminSession = (storage: StorageLike): AdminSession | null => {
  const stored = storage.getItem(adminSessionStorageKey);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as AdminSession;
    if (
      typeof parsed.token === 'string' &&
      parsed.token.trim() &&
      parsed.user &&
      Array.isArray(parsed.permissions)
    ) {
      return parsed;
    }
  } catch {
    storage.removeItem(adminSessionStorageKey);
    return null;
  }
  storage.removeItem(adminSessionStorageKey);
  return null;
};

export const saveAdminSession = (storage: StorageLike, session: AdminSession | null) => {
  if (!session) {
    storage.removeItem(adminSessionStorageKey);
    return;
  }
  storage.setItem(adminSessionStorageKey, JSON.stringify(session));
};

export const getOrCreateInstallationId = (
  storage: StorageLike,
  randomUUID: () => string = () => globalThis.crypto.randomUUID(),
) => {
  const existing = storage.getItem(adminInstallationStorageKey);
  if (existing && uuidPattern.test(existing)) return existing;
  const generated = randomUUID();
  if (!uuidPattern.test(generated)) {
    throw new Error('Secure installation UUID generation failed');
  }
  storage.setItem(adminInstallationStorageKey, generated);
  return generated;
};

export const hasModerationRead = (session: AdminSession | null) =>
  Boolean(session?.permissions.includes('moderation:read'));

export const hasModerationDecision = (session: AdminSession | null) =>
  Boolean(session?.permissions.includes('moderation:decide'));

export const isAuthExpiryError = (error: AdminApiError) =>
  error.code === 'AUTH_REQUIRED' || error.code === 'TOKEN_INVALID';

export const isConflictError = (error: AdminApiError) =>
  error.code === 'VERSION_CONFLICT' || error.code === 'STATE_CONFLICT';

export const queueViewState = (input: {
  loading: boolean;
  error: AdminApiError | null;
  itemCount: number;
}) => {
  if (input.loading) return 'loading';
  if (input.error) return 'error';
  if (input.itemCount === 0) return 'empty';
  return 'ready';
};

export const createSingleFlightGuard = () => {
  let active = false;
  return {
    tryStart() {
      if (active) return false;
      active = true;
      return true;
    },
    finish() {
      active = false;
    },
  };
};
