import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  AdminListingReviewDecisionRequestSchema,
  AdminListingReviewFiltersSchema,
  IdempotencyKeySchema,
  type MediaProvider,
} from '@rental/contracts';
import type { AuthenticationProvider } from '../auth/provider.js';
import type { AuthRepository } from '../auth/repository.js';
import type { SessionService } from '../auth/sessionService.js';
import { AppError } from '../errors.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import type { MediaRepository } from '../media/repository.js';
import type { ListingRepository } from './repository.js';
import { AdminListingReviewService } from './adminReviewService.js';

const adminReadRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

const adminDecisionRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

export const createAdminListingReviewRouter = (
  authProvider: AuthenticationProvider,
  sessions: SessionService,
  authRepository: AuthRepository,
  listings: ListingRepository,
  media: MediaRepository,
  mediaProvider: MediaProvider,
) => {
  const router = Router();
  const auth = authenticate(authProvider, sessions);
  const service = new AdminListingReviewService(
    listings,
    media,
    mediaProvider,
    authRepository,
  );

  router.get(
    '/admin/listing-reviews',
    adminReadRateLimit,
    auth,
    requirePermission('moderation:read'),
    async (req, res, next) => {
      try {
        const input = AdminListingReviewFiltersSchema.parse(req.query);
        const data = await service.listQueue(input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/admin/listing-reviews/:id',
    adminReadRateLimit,
    auth,
    requirePermission('moderation:read'),
    async (req, res, next) => {
      try {
        const review = await service.getDetail(routeParam(req.params.id));
        res.json({ ok: true, data: { review }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/admin/listing-reviews/:id/decisions',
    adminDecisionRateLimit,
    auth,
    requirePermission('moderation:decide'),
    async (req, res, next) => {
      try {
        const idempotencyKey = req.header('idempotency-key');
        if (!idempotencyKey) {
          throw new AppError(400, 'VALIDATION_FAILED', 'Idempotency-Key is required');
        }
        IdempotencyKeySchema.parse(idempotencyKey);
        const input = AdminListingReviewDecisionRequestSchema.parse(req.body);
        const result = await service.decide(
          req.user!,
          routeParam(req.params.id),
          input,
          idempotencyKey,
          req.correlationId,
        );
        res.json({ ok: true, data: result, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
};

const routeParam = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';
