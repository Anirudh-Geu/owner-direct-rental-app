import type { RequestHandler } from 'express';
import type { AuthenticationProvider } from '../auth/provider.js';
import { InvalidTokenError } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { AppError } from '../errors.js';
import { hasPermission, type Permission } from '../auth/permissions.js';

type BearerTokenResult =
  { ok: true; token: string } | { ok: false; reason: 'missing' | 'malformed' };

export const extractBearerToken = (authorizationHeader: string | undefined): BearerTokenResult => {
  if (!authorizationHeader) return { ok: false, reason: 'missing' };
  const match = authorizationHeader.match(/^Bearer ([^\s]+)$/i);
  if (!match?.[1]) return { ok: false, reason: 'malformed' };
  return { ok: true, token: match[1] };
};

export const authenticationError = (result: Extract<BearerTokenResult, { ok: false }>) =>
  result.reason === 'missing'
    ? new AppError(401, 'AUTH_REQUIRED', 'Authentication is required')
    : new AppError(401, 'TOKEN_INVALID', 'Authentication token is invalid');

export const logInvalidAuthentication = (
  req: Parameters<RequestHandler>[0],
  provider: AuthenticationProvider,
  error: InvalidTokenError,
) => {
  req.log?.warn(
    {
      auth: {
        provider: provider.name,
        failureCategory: error.diagnostics.category,
        ...(error.diagnostics.firebaseCode ? { firebaseCode: error.diagnostics.firebaseCode } : {}),
        ...(error.diagnostics.httpStatus ? { httpStatus: error.diagnostics.httpStatus } : {}),
      },
      correlationId: req.correlationId,
    },
    'authentication token rejected',
  );
};

export const authenticate =
  (provider: AuthenticationProvider, sessions: SessionService): RequestHandler =>
  async (req, _res, next) => {
    const bearer = extractBearerToken(req.header('authorization'));
    if (!bearer.ok) return next(authenticationError(bearer));
    try {
      const identity = await provider.verifyToken(bearer.token);
      req.user = await sessions.getAuthenticatedUser(identity);
      next();
    } catch (error) {
      if (error instanceof InvalidTokenError) {
        logInvalidAuthentication(req, provider, error);
        next(new AppError(401, 'TOKEN_INVALID', 'Authentication token is invalid'));
        return;
      }
      next(error);
    }
  };

export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
    if (!hasPermission(req.user.roles, permission))
      return next(
        new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'),
      );
    next();
  };

export const requireAgeDeclaration: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
  if (!req.user.age18DeclaredAt)
    return next(
      new AppError(403, 'AGE_DECLARATION_REQUIRED', 'Please confirm you are at least 18 years old'),
    );
  next();
};
