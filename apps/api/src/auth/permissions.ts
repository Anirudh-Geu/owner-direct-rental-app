import type { UserRole } from '@rental/contracts';

export type Permission =
  | 'profile:read'
  | 'listing:manage'
  | 'moderation:read'
  | 'moderation:decide'
  | 'administration:manage';

const grants: Record<UserRole, readonly Permission[]> = {
  seeker: ['profile:read'],
  owner: ['profile:read', 'listing:manage'],
  pg_manager: ['profile:read', 'listing:manage'],
  moderator: ['profile:read', 'moderation:read', 'moderation:decide'],
  administrator: ['profile:read', 'moderation:read', 'moderation:decide', 'administration:manage']
};

export const hasPermission = (roles: readonly UserRole[], permission: Permission) => roles.some((role) => grants[role].includes(permission));
export const permissionsForRoles = (roles: readonly UserRole[]) => [...new Set(roles.flatMap((role) => grants[role]))];
