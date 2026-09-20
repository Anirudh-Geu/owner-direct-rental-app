import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  IdempotencyKeySchema,
  ListingCategorySchema,
  ListingDraftCreateRequestSchema,
  ListingDraftUpdateRequestSchema,
  PublisherDeclarationAcceptanceRequestSchema,
  getListingRequiredFieldMatrix,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import type { AuthenticationProvider } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { AppError } from '../errors.js';
import { authenticate, requireAgeDeclaration, requirePermission } from '../middleware/auth.js';
import type { MediaRepository } from '../media/repository.js';
import type { ListingRepository } from './repository.js';
import { ListingService } from './service.js';

const listingRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

export const createListingRouter = (
  env: Environment,
  provider: AuthenticationProvider,
  sessions: SessionService,
  repository: ListingRepository,
  _mediaRepository: MediaRepository,
) => {
  void _mediaRepository;
  const router = Router();
  const service = new ListingService(repository, env);
  const auth = authenticate(provider, sessions);
  const publisherGate = [
    auth,
    requirePermission('listing:manage'),
    requireActivePublisherRole,
  ] as const;

  router.post(
    '/listings',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = ListingDraftCreateRequestSchema.parse(req.body);
        const idempotencyKeyHeader = req.header('idempotency-key');
        const idempotencyKey = idempotencyKeyHeader
          ? IdempotencyKeySchema.parse(idempotencyKeyHeader)
          : undefined;
        const listing = await service.createDraft(req.user!, input, idempotencyKey);
        res
          .status(201)
          .json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/listings/mine', listingRateLimit, ...publisherGate, async (req, res, next) => {
    try {
      const results = await service.listMine(req.user!);
      res.json({ ok: true, data: { results }, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/listings/:id', listingRateLimit, ...publisherGate, async (req, res, next) => {
    try {
      const listing = await service.getOwned(req.user!, routeParam(req.params.id));
      res.json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/listings/:id',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = ListingDraftUpdateRequestSchema.parse(req.body);
        const listing = await service.updateDraft(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/listings/:id/submit',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = PublisherDeclarationAcceptanceRequestSchema.parse(req.body);
        const idempotencyKey = IdempotencyKeySchema.parse(req.header('idempotency-key'));
        const deviceId = req.header('x-device-id');
        const context = {
          ...(req.ip ? { ipAddress: req.ip } : {}),
          ...(deviceId ? { deviceId } : {}),
          correlationId: req.correlationId,
        };
        const result = await service.submitDraft(
          req.user!,
          routeParam(req.params.id),
          input,
          idempotencyKey,
          context,
        );
        res.json({ ok: true, data: { submission: result }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/listing-requirements/:category',
    listingRateLimit,
    ...publisherGate,
    (req, res, next) => {
      try {
        const category = ListingCategorySchema.parse(req.params.category);
        res.json({
          ok: true,
          data: { matrix: getListingRequiredFieldMatrix(category) },
          meta: { correlationId: req.correlationId },
        });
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
