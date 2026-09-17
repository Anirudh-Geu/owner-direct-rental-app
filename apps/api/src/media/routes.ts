import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  CompleteListingPhotoUploadRequestSchema,
  DeleteListingMediaRequestSchema,
  IdempotencyKeySchema,
  ReorderListingMediaRequestSchema,
  SignedListingPhotoUploadRequestSchema,
  type MediaProvider,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import type { AuthenticationProvider } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { AppError } from '../errors.js';
import { authenticate, requireAgeDeclaration, requirePermission } from '../middleware/auth.js';
import type { ListingRepository } from '../listings/repository.js';
import type { MediaRepository } from './repository.js';
import { MediaService } from './service.js';

const mediaReadRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 80,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

const mediaWriteRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

export const createMediaRouter = (
  env: Environment,
  authProvider: AuthenticationProvider,
  sessions: SessionService,
  listings: ListingRepository,
  media: MediaRepository,
  provider: MediaProvider,
) => {
  const router = Router();
  const service = new MediaService(env, listings, media, provider);
  const auth = authenticate(authProvider, sessions);
  const publisherGate = [
    auth,
    requirePermission('listing:manage'),
    requireActivePublisherRole,
    requireAgeDeclaration,
  ] as const;

  router.post(
    '/listings/:id/media/sign',
    mediaWriteRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const input = SignedListingPhotoUploadRequestSchema.parse(req.body);
        const upload = await service.createSignedUpload(
          req.user!,
          routeParam(req.params.id),
          input,
        );
        res.json({ ok: true, data: { upload }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/listings/:id/media/complete',
    mediaWriteRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const input = CompleteListingPhotoUploadRequestSchema.parse(req.body);
        const mediaDto = await service.completeUpload(req.user!, routeParam(req.params.id), input);
        res.status(201).json({
          ok: true,
          data: { media: mediaDto },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/listings/:id/media',
    mediaReadRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const result = await service.listOwnedMedia(req.user!, routeParam(req.params.id));
        res.json({ ok: true, data: result, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/listings/:id/media/order',
    mediaWriteRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const input = ReorderListingMediaRequestSchema.parse(req.body);
        const result = await service.reorderMedia(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data: result, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/listings/:id/media/:mediaId',
    mediaWriteRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const idempotencyKey = req.header('idempotency-key');
        if (!idempotencyKey) {
          throw new AppError(400, 'VALIDATION_FAILED', 'Idempotency-Key is required');
        }
        IdempotencyKeySchema.parse(idempotencyKey);
        const input = DeleteListingMediaRequestSchema.parse(req.body ?? {});
        const result = await service.deleteMedia(
          req.user!,
          routeParam(req.params.id),
          routeParam(req.params.mediaId),
          input,
          idempotencyKey,
        );
        res.json({ ok: true, data: result, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
};

const requireActivePublisherRole: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication is required'));
  if (req.user.activeRole !== 'owner' && req.user.activeRole !== 'pg_manager') {
    return next(
      new AppError(
        403,
        'FORBIDDEN',
        'Switch to an owner or PG manager role before managing listings',
      ),
    );
  }
  next();
};

const routeParam = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';
