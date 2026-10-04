import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  PublicListingQuerySchema,
  PublicMapQuerySchema,
  SavedSearchCreateRequestSchema,
  SavedSearchPatchRequestSchema,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import type { AuthenticationProvider } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { authenticate } from '../middleware/auth.js';
import type { ListingRepository } from '../listings/repository.js';
import type { MediaRepository } from '../media/repository.js';
import type { MediaProvider } from '@rental/contracts';
import type { DiscoveryRepository } from './repository.js';
import { DiscoveryService } from './service.js';

const publicDiscoveryRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

const seekerDiscoveryRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 80,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

const favoriteListQuerySchema = z
  .object({
    cursor: z.string().trim().min(1).max(600).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const createDiscoveryRouter = (
  env: Environment,
  authProvider: AuthenticationProvider,
  sessions: SessionService,
  listings: ListingRepository,
  media: MediaRepository,
  mediaProvider: MediaProvider,
  discovery: DiscoveryRepository,
) => {
  const router = Router();
  const service = new DiscoveryService(env, listings, media, mediaProvider, discovery);
  const auth = authenticate(authProvider, sessions);

  router.get('/listings/discover', publicDiscoveryRateLimit, async (req, res, next) => {
    try {
      const input = PublicListingQuerySchema.parse(normalizePublicQuery(req.query));
      const data = await service.discover(input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/listings/search', publicDiscoveryRateLimit, async (req, res, next) => {
    try {
      const input = PublicListingQuerySchema.parse({
        ...normalizePublicQuery(req.query),
        ...(!('sort' in req.query) && 'q' in req.query ? { sort: 'relevance' } : {}),
      });
      const data = await service.search(input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/listings/map', publicDiscoveryRateLimit, async (req, res, next) => {
    try {
      const input = PublicMapQuerySchema.parse(normalizePublicQuery(req.query));
      const data = await service.map(input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/listings/:id/public', publicDiscoveryRateLimit, async (req, res, next) => {
    try {
      const data = await service.getPublicListing(routeParam(req.params.id));
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/listings/:id/public/media', publicDiscoveryRateLimit, async (req, res, next) => {
    try {
      const data = await service.getPublicMedia(routeParam(req.params.id));
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/me/favorites/:listingId',
    seekerDiscoveryRateLimit,
    auth,
    async (req, res, next) => {
      try {
        const data = await service.addFavorite(req.user!, routeParam(req.params.listingId));
        res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    '/me/favorites/:listingId',
    seekerDiscoveryRateLimit,
    auth,
    async (req, res, next) => {
      try {
        const data = await service.removeFavorite(req.user!, routeParam(req.params.listingId));
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/me/favorites', seekerDiscoveryRateLimit, auth, async (req, res, next) => {
    try {
      const input = favoriteListQuerySchema.parse(normalizeOptionalQuery(req.query));
      const data = await service.listFavorites(req.user!, {
        limit: input.limit,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      });
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/me/saved-searches', seekerDiscoveryRateLimit, auth, async (req, res, next) => {
    try {
      const input = SavedSearchCreateRequestSchema.parse(req.body);
      const data = await service.createSavedSearch(req.user!, input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/me/saved-searches', seekerDiscoveryRateLimit, auth, async (req, res, next) => {
    try {
      const data = await service.listSavedSearches(req.user!);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/me/saved-searches/:id', seekerDiscoveryRateLimit, auth, async (req, res, next) => {
    try {
      const input = SavedSearchPatchRequestSchema.parse(req.body);
      const data = await service.updateSavedSearch(req.user!, routeParam(req.params.id), input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.delete(
    '/me/saved-searches/:id',
    seekerDiscoveryRateLimit,
    auth,
    async (req, res, next) => {
      try {
        const data = await service.deleteSavedSearch(req.user!, routeParam(req.params.id));
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
};

const routeParam = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';

const normalizePublicQuery = (query: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(query).flatMap(([key, value]) => {
      const normalized = normalizeOptionalQueryValue(key, value);
      return normalized === undefined ? [] : [[key, normalized]];
    }),
  );

const normalizeOptionalQuery = (query: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(query).flatMap(([key, value]) => {
      const normalized = normalizeOptionalQueryValue(key, value);
      return normalized === undefined ? [] : [[key, normalized]];
    }),
  );

const normalizeOptionalQueryValue = (key: string, value: unknown): unknown => {
  if (Array.isArray(value)) {
    const items = value
      .map((item) => normalizeOptionalQueryValue(key, item))
      .filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (key === 'category' && trimmed.toLowerCase() === 'all') return undefined;
  return value;
};
