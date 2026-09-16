import type { RequestHandler } from 'express';
import type { AuthenticationProvider } from '../auth/provider.js';
import { InvalidTokenError } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { AppError } from '../errors.js';
import { hasPermission, type Permission } from '../auth/permissions.js';

export const authenticate =
  (provider: AuthenticationProvider, sessions: SessionService): RequestHandler =>
  async (req, _res, next) => {
    const match = req.header('authorization')?.match(/^Bearer (.+)$/);
    if (!match?.[1]) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
    try {
      const identity = await provider.verifyToken(match[1]);
      req.user = await sessions.getAuthenticatedUser(identity);
      next();
    } catch (error) {
      next(error instanceof InvalidTokenError ? new AppError(401, 'TOKEN_INVALID', 'Authentication token is invalid') : error);
    }
  };

export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
    if (!hasPermission(req.user.roles, permission)) return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
    next();
  };

export const requireAgeDeclaration: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
  if (!req.user.age18DeclaredAt) return next(new AppError(403, 'AGE_DECLARATION_REQUIRED', 'Please confirm you are at least 18 years old'));
  next();
};
