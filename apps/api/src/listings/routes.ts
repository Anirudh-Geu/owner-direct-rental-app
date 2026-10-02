import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  IdempotencyKeySchema,
  CancelPendingListingRevisionRequestSchema,
  ListingCategorySchema,
  ListingDraftCreateRequestSchema,
  ListingDraftUpdateRequestSchema,
  ListingEditSubmitRequestSchema,
  OwnerInventoryUnitCreateRequestSchema,
  OwnerInventoryUnitPatchRequestSchema,
  OwnerListingOperationRequestSchema,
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
import { ListingService, type OwnerLeadSummaryProvider } from './service.js';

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
  mediaRepository: MediaRepository,
  leadSummaryProvider?: OwnerLeadSummaryProvider,
) => {
  const router = Router();
  const service = new ListingService(
    repository,
    mediaRepository,
    env,
    undefined,
    leadSummaryProvider,
  );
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

  router.get(
    '/listings/owner-dashboard',
    listingRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const data = await service.getOwnerDashboard(req.user!);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/listings/:id', listingRateLimit, ...publisherGate, async (req, res, next) => {
    try {
      const listing = await service.getOwned(req.user!, routeParam(req.params.id));
      res.json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/listings/:id/edit-state',
    listingRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const data = await service.getEditableState(req.user!, routeParam(req.params.id));
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/listings/:id/revisions/pending',
    listingRateLimit,
    ...publisherGate,
    async (req, res, next) => {
      try {
        const listing = await service.getOwned(req.user!, routeParam(req.params.id));
        res.json({
          ok: true,
          data: { pendingRevision: listing.pendingRevision ?? null },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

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
        res.json({
          ok: true,
          data: { submission: result },
          meta: { correlationId: req.correlationId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/listings/:id/edit',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = ListingEditSubmitRequestSchema.parse(req.body);
        const idempotencyKey = IdempotencyKeySchema.parse(req.header('idempotency-key'));
        const edit = await service.submitEdit(
          req.user!,
          routeParam(req.params.id),
          input,
          idempotencyKey,
          { correlationId: req.correlationId },
        );
        res.json({ ok: true, data: { edit }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/listings/:id/revisions/pending/cancel',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = CancelPendingListingRevisionRequestSchema.parse(req.body);
        const listing = await service.cancelPendingEdit(
          req.user!,
          routeParam(req.params.id),
          input,
          req.correlationId,
        );
        res.json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  for (const [path, operation] of [
    ['pause', 'pause'],
    ['renew', 'renew'],
    ['mark-rented', 'mark_rented'],
    ['republish', 'republish'],
  ] as const) {
    router.post(
      `/listings/:id/${path}`,
      listingRateLimit,
      ...publisherGate,
      requireAgeDeclaration,
      async (req, res, next) => {
        try {
          const input = OwnerListingOperationRequestSchema.parse(req.body);
          const listing = await service.applyOwnerOperation(
            req.user!,
            routeParam(req.params.id),
            operation,
            input,
            req.correlationId,
          );
          res.json({ ok: true, data: { listing }, meta: { correlationId: req.correlationId } });
        } catch (error) {
          next(error);
        }
      },
    );
  }

  router.get('/listings/:id/units', listingRateLimit, ...publisherGate, async (req, res, next) => {
    try {
      const results = await service.listInventoryUnits(req.user!, routeParam(req.params.id));
      res.json({ ok: true, data: { results }, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/listings/:id/units',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = OwnerInventoryUnitCreateRequestSchema.parse(req.body);
        const unit = await service.createInventoryUnit(req.user!, routeParam(req.params.id), input);
        res
          .status(201)
          .json({ ok: true, data: { unit }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/listings/:id/units/:unitId',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const input = OwnerInventoryUnitPatchRequestSchema.parse(req.body);
        const unit = await service.updateInventoryUnit(
          req.user!,
          routeParam(req.params.id),
          routeParam(req.params.unitId),
          input,
        );
        res.json({ ok: true, data: { unit }, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/listings/:id/units/:unitId',
    listingRateLimit,
    ...publisherGate,
    requireAgeDeclaration,
    async (req, res, next) => {
      try {
        const result = await service.deleteInventoryUnit(
          req.user!,
          routeParam(req.params.id),
          routeParam(req.params.unitId),
        );
        res.json({ ok: true, data: result, meta: { correlationId: req.correlationId } });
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
