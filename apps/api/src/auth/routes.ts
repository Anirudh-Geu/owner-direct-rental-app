import type { RequestHandler } from 'express';
import { Router } from 'express';
import {
  AgeDeclarationRequestSchema,
  ConsentRequestSchema,
  DeleteAccountRequestSchema,
  OtpStartRequestSchema,
  PreferencesPatchSchema,
  ProfilePatchSchema,
  RoleSwitchRequestSchema,
  SessionRequestSchema,
} from '@rental/contracts';
import type { AuthenticationProvider } from './provider.js';
import { InvalidTokenError } from './provider.js';
import type { SessionService } from './sessionService.js';
import { sessionEnvelope } from './sessionService.js';
import {
  authenticate,
  authenticationError,
  extractBearerToken,
  logInvalidAuthentication,
  requirePermission,
} from '../middleware/auth.js';
import { AppError } from '../errors.js';

export const createAuthRouter = (provider: AuthenticationProvider, sessions: SessionService) => {
  const router = Router();
  const auth = authenticate(provider, sessions);

  router.post('/auth/otp/start', validateOtpStart(sessions), (req, res) =>
    res.json({ ok: true, data: res.locals.otpStart, meta: { correlationId: req.correlationId } }),
  );

  router.post('/session', async (req, res, next) => {
    const bearer = extractBearerToken(req.header('authorization'));
    if (!bearer.ok) return next(authenticationError(bearer));
    try {
      const input = SessionRequestSchema.parse(req.body);
      const identity = await provider.verifyToken(bearer.token);
      const sessionInput = {
        ...(input.language ? { language: input.language } : {}),
        ...(input.activeRole ? { activeRole: input.activeRole } : {}),
      };
      const user = await sessions.createOrUpdateSession(identity, sessionInput);
      res.json({
        ok: true,
        data: sessionEnvelope(sessions, user),
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      if (error instanceof InvalidTokenError) {
        logInvalidAuthentication(req, provider, error);
        next(new AppError(401, 'TOKEN_INVALID', 'Authentication token is invalid'));
        return;
      }
      next(error);
    }
  });

  router.get('/me', auth, requirePermission('profile:read'), async (req, res, next) => {
    try {
      res.json({
        ok: true,
        data: await sessions.getMe(req.user?.id ?? ''),
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/me', auth, requirePermission('profile:read'), async (req, res, next) => {
    try {
      const input = ProfilePatchSchema.parse(req.body);
      const patch = {
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.language ? { language: input.language } : {}),
        ...(input.seekerProfile?.preferredCities
          ? { seekerProfile: { preferredCities: input.seekerProfile.preferredCities } }
          : {}),
        ...(input.ownerProfile
          ? {
              ownerProfile: {
                ...(input.ownerProfile.businessName
                  ? { businessName: input.ownerProfile.businessName }
                  : {}),
                ...(input.ownerProfile.managerName
                  ? { managerName: input.ownerProfile.managerName }
                  : {}),
              },
            }
          : {}),
      };
      res.json({
        ok: true,
        data: { user: await sessions.updateProfile(req.user?.id ?? '', patch) },
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/preferences', auth, requirePermission('profile:read'), async (req, res, next) => {
    try {
      res.json({
        ok: true,
        data: { preferences: (await sessions.getMe(req.user?.id ?? '')).preferences },
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/me/preferences',
    auth,
    requirePermission('profile:read'),
    async (req, res, next) => {
      try {
        const input = PreferencesPatchSchema.parse(req.body);
        const patch = {
          ...(input.marketingConsent !== undefined
            ? { marketingConsent: input.marketingConsent }
            : {}),
          ...(input.analyticsOptIn !== undefined ? { analyticsOptIn: input.analyticsOptIn } : {}),
          ...(input.language ? { language: input.language } : {}),
        };
        res.json({
          ok: true,
          data: { preferences: await sessions.updatePreferences(req.user?.id ?? '', patch) },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post('/me/role', auth, requirePermission('profile:read'), async (req, res, next) => {
    try {
      const input = RoleSwitchRequestSchema.parse(req.body);
      res.json({
        ok: true,
        data: { user: await sessions.switchRole(req.user?.id ?? '', input.activeRole) },
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/me/age-declaration',
    auth,
    requirePermission('profile:read'),
    async (req, res, next) => {
      try {
        const input = AgeDeclarationRequestSchema.parse(req.body);
        res.json({
          ok: true,
          data: {
            user: await sessions.recordAgeDeclaration(req.user?.id ?? '', {
              consentVersion: input.consentVersion,
              language: req.user?.language ?? 'en',
            }),
          },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/privacy/consents',
    auth,
    requirePermission('profile:read'),
    async (req, res, next) => {
      try {
        const input = ConsentRequestSchema.parse(req.body);
        res.json({
          ok: true,
          data: { consentRecord: await sessions.recordConsent(req.user?.id ?? '', input) },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete('/me', auth, requirePermission('profile:read'), async (req, res, next) => {
    try {
      const input = DeleteAccountRequestSchema.parse(req.body);
      const idempotencyKey = req.header('idempotency-key');
      const deletionInput = {
        ...(input.reason ? { reason: input.reason } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
      };
      const dataRequest = await sessions.requestAccountDeletion(req.user?.id ?? '', deletionInput);
      res.json({
        ok: true,
        data: {
          dataRequest: {
            id: dataRequest.id,
            type: dataRequest.type,
            status: dataRequest.status,
            dueAt: dataRequest.dueAt.toISOString(),
            createdAt: dataRequest.createdAt.toISOString(),
          },
        },
        meta: { correlationId: req.correlationId },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
};

const validateOtpStart =
  (sessions: SessionService): RequestHandler =>
  async (req, res, next) => {
    try {
      const input = OtpStartRequestSchema.parse(req.body);
      const ipAddress = req.ip || req.socket.remoteAddress || 'unknown';
      res.locals.otpStart = await sessions.startOtp({
        phoneNumber: input.phoneNumber,
        deviceId: input.device.deviceId,
        ipAddress,
      });
      next();
    } catch (error) {
      next(error);
    }
  };
