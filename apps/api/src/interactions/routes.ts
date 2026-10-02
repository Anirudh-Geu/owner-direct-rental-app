import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  BlockCreateRequestSchema,
  ContactRequestAcceptRequestSchema,
  ContactRequestCreateRequestSchema,
  ContactRequestDeclineRequestSchema,
  ConversationCreateRequestSchema,
  ConversationEndRequestSchema,
  ConversationListQuerySchema,
  IdempotencyKeySchema,
  MessageCreateRequestSchema,
  MessageListQuerySchema,
  MessageReadRequestSchema,
  VisitAcceptRequestSchema,
  VisitCancelRequestSchema,
  VisitCompleteRequestSchema,
  VisitOutcomeRequestSchema,
  VisitProposeRequestSchema,
  VisitRequestCreateRequestSchema,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import type { AuthenticationProvider } from '../auth/provider.js';
import type { SessionService } from '../auth/sessionService.js';
import { authenticate } from '../middleware/auth.js';
import type { ListingRepository } from '../listings/repository.js';
import type { InteractionsRepository } from './repository.js';
import { InteractionsService } from './service.js';

const interactionRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 80,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

export const createInteractionsRouter = (
  env: Environment,
  authProvider: AuthenticationProvider,
  sessions: SessionService,
  listings: ListingRepository,
  interactions: InteractionsRepository,
) => {
  const router = Router();
  const auth = authenticate(authProvider, sessions);
  const service = new InteractionsService(listings, interactions, env);

  router.post('/contact-requests', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = ContactRequestCreateRequestSchema.parse(req.body);
      const data = await service.createContactRequest(req.user!, input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/contact-requests/:id/accept',
    interactionRateLimit,
    auth,
    async (req, res, next) => {
      try {
        const input = ContactRequestAcceptRequestSchema.parse(req.body);
        const data = await service.acceptContactRequest(
          req.user!,
          routeParam(req.params.id),
          input,
        );
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/contact-requests/:id/decline',
    interactionRateLimit,
    auth,
    async (req, res, next) => {
      try {
        const input = ContactRequestDeclineRequestSchema.parse(req.body);
        const data = await service.declineContactRequest(
          req.user!,
          routeParam(req.params.id),
          input,
        );
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/conversations', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = ConversationListQuerySchema.parse(req.query);
      const data = await service.listConversations(req.user!, input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/conversations', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = ConversationCreateRequestSchema.parse(req.body);
      const data = await service.createConversation(req.user!, input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/conversations/:id', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const data = await service.getConversation(req.user!, routeParam(req.params.id));
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.get('/conversations/:id/messages', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = MessageListQuerySchema.parse(req.query);
      const data = await service.listMessages(req.user!, routeParam(req.params.id), input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/conversations/:id/messages', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = MessageCreateRequestSchema.parse(req.body);
      const data = await service.sendMessage(req.user!, routeParam(req.params.id), input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/conversations/:id/read', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = MessageReadRequestSchema.parse(req.body);
      const data = await service.markRead(req.user!, routeParam(req.params.id), input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/conversations/:id/end', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = ConversationEndRequestSchema.parse(req.body);
      const data = await service.endConversation(req.user!, routeParam(req.params.id), input);
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/blocks', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = BlockCreateRequestSchema.parse(req.body);
      const data = await service.blockUser(req.user!, input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/blocks/:blockedUserId', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const data = await service.unblockUser(req.user!, routeParam(req.params.blockedUserId));
      res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.post('/visits', interactionRateLimit, auth, async (req, res, next) => {
    try {
      const input = VisitRequestCreateRequestSchema.parse(req.body);
      const data = await service.createVisit(req.user!, input);
      res.status(201).json({ ok: true, data, meta: { correlationId: req.correlationId } });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/visits/:id/accept',
    interactionRateLimit,
    auth,
    requireIdempotency,
    async (req, res, next) => {
      try {
        const input = VisitAcceptRequestSchema.parse(req.body);
        const data = await service.acceptVisit(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/visits/:id/propose',
    interactionRateLimit,
    auth,
    requireIdempotency,
    async (req, res, next) => {
      try {
        const input = VisitProposeRequestSchema.parse(req.body);
        const data = await service.proposeVisit(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/visits/:id/cancel',
    interactionRateLimit,
    auth,
    requireIdempotency,
    async (req, res, next) => {
      try {
        const input = VisitCancelRequestSchema.parse(req.body);
        const data = await service.cancelVisit(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/visits/:id/complete',
    interactionRateLimit,
    auth,
    requireIdempotency,
    async (req, res, next) => {
      try {
        const input = VisitCompleteRequestSchema.parse(req.body);
        const data = await service.completeVisit(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/visits/:id/outcome',
    interactionRateLimit,
    auth,
    requireIdempotency,
    async (req, res, next) => {
      try {
        const input = VisitOutcomeRequestSchema.parse(req.body);
        const data = await service.recordVisitOutcome(req.user!, routeParam(req.params.id), input);
        res.json({ ok: true, data, meta: { correlationId: req.correlationId } });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
};

const requireIdempotency: RequestHandler = (req, _res, next) => {
  try {
    IdempotencyKeySchema.parse(req.header('idempotency-key'));
    next();
  } catch (error) {
    next(error);
  }
};

const routeParam = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? '';
