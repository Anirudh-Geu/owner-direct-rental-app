import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import pinoHttp from 'pino-http';
import type { Environment } from '@rental/config';
import type { AuthenticationProvider } from './auth/provider.js';
import { correlationId } from './middleware/correlation.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { createLogger } from './logger.js';
import { authenticate, requirePermission } from './middleware/auth.js';
import type { AuthRepository } from './auth/repository.js';
import { InMemoryAuthRepository } from './auth/memoryRepository.js';
import { SessionService } from './auth/sessionService.js';
import { createAuthRouter } from './auth/routes.js';
import type { ListingRepository } from './listings/repository.js';
import { InMemoryListingRepository } from './listings/memoryRepository.js';
import { createListingRouter } from './listings/routes.js';
import { createAdminListingReviewRouter } from './listings/adminReviewRoutes.js';
import type { MediaProvider } from '@rental/contracts';
import type { MediaRepository } from './media/repository.js';
import { InMemoryMediaRepository } from './media/memoryRepository.js';
import { FakeMediaProvider } from './media/fakeProvider.js';
import { createMediaRouter } from './media/routes.js';
import type { DiscoveryRepository } from './discovery/repository.js';
import { InMemoryDiscoveryRepository } from './discovery/memoryRepository.js';
import { createDiscoveryRouter } from './discovery/routes.js';
import type { InteractionsRepository } from './interactions/repository.js';
import { InMemoryInteractionsRepository } from './interactions/memoryRepository.js';
import { createInteractionsRouter } from './interactions/routes.js';
import { InteractionsService } from './interactions/service.js';

export const createApp = (
  env: Environment,
  auth: AuthenticationProvider,
  repository: AuthRepository = new InMemoryAuthRepository(),
  listingRepository: ListingRepository = new InMemoryListingRepository(),
  mediaRepository: MediaRepository = new InMemoryMediaRepository(),
  mediaProvider: MediaProvider = new FakeMediaProvider({
    ttlSeconds: env.CLOUDINARY_SIGNATURE_TTL_SECONDS,
    maxBytes: env.MEDIA_MAX_BYTES,
  }),
  discoveryRepository: DiscoveryRepository = new InMemoryDiscoveryRepository(),
  interactionsRepository: InteractionsRepository = new InMemoryInteractionsRepository(),
) => {
  const app = express();
  const sessions = new SessionService(repository, env);
  const interactionsService = new InteractionsService(
    listingRepository,
    interactionsRepository,
    env,
  );
  app.disable('x-powered-by');
  app.use(
    correlationId,
    pinoHttp({ logger: createLogger(env.LOG_LEVEL) }),
    helmet(),
    cors({ origin: env.CORS_ORIGINS, credentials: true }),
    express.json({ limit: '100kb' }),
    express.urlencoded({ extended: false, limit: '20kb' }),
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  );
  const router = express.Router();
  router.get('/health', (_req, res) =>
    res.json({ ok: true, data: { status: 'ok', version: '0.1.0' } }),
  );
  router.get(
    '/auth-check',
    authenticate(auth, sessions),
    requirePermission('profile:read'),
    (req, res) =>
      res.json({
        ok: true,
        data: { userId: req.user?.id },
        meta: { correlationId: req.correlationId },
      }),
  );
  router.use(createAuthRouter(auth, sessions));
  router.use(
    createAdminListingReviewRouter(
      auth,
      sessions,
      repository,
      listingRepository,
      mediaRepository,
      mediaProvider,
    ),
  );
  router.use(
    createDiscoveryRouter(
      env,
      auth,
      sessions,
      listingRepository,
      mediaRepository,
      mediaProvider,
      discoveryRepository,
    ),
  );
  router.use(
    createInteractionsRouter(env, auth, sessions, listingRepository, interactionsRepository),
  );
  router.use(
    createListingRouter(
      env,
      auth,
      sessions,
      listingRepository,
      mediaRepository,
      interactionsService,
    ),
  );
  router.use(
    createMediaRouter(env, auth, sessions, listingRepository, mediaRepository, mediaProvider),
  );
  app.use('/api/v1', router);
  app.use(notFound, errorHandler);
  return app;
};
