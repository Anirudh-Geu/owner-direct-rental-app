import {
  BlockDtoSchema,
  ContactRequestDtoSchema,
  ConversationDtoSchema,
  MessageDtoSchema,
  NotificationDtoSchema,
  OwnerLeadSummaryDtoSchema,
  VisitDtoSchema,
  type BlockCreateRequest,
  type ContactRequestAcceptRequest,
  type ContactRequestCreateRequest,
  type ContactRequestDeclineRequest,
  type ConversationCreateRequest,
  type ConversationEndRequest,
  type ConversationListQuery,
  type MessageCreateRequest,
  type MessageListQuery,
  type MessageReadRequest,
  type OwnerLeadSummaryDto,
  type VisitAcceptRequest,
  type VisitCancelRequest,
  type VisitCompleteRequest,
  type VisitOutcomeRequest,
  type VisitProposeRequest,
  type VisitRequestCreateRequest,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { ListingRepository, StoredListing } from '../listings/repository.js';
import type {
  InteractionsRepository,
  StoredBlock,
  StoredContactRequest,
  StoredConversation,
  StoredMessage,
  StoredNotification,
  StoredVisit,
} from './repository.js';

export class InteractionsService {
  constructor(
    private readonly listings: ListingRepository,
    private readonly interactions: InteractionsRepository,
    private readonly env: Environment,
  ) {}

  async createContactRequest(user: AuthenticatedUser, input: ContactRequestCreateRequest) {
    this.requireSeeker(user);
    this.requireAge(user);
    const listing = await this.requireLiveListing(input.propertyId);
    this.rejectSelfInteraction(user, listing);
    await this.rejectBlocked(user.id, listing.ownerId);
    const result = await this.interactions.createContactRequest({
      propertyId: listing.id,
      seekerId: user.id,
      ownerId: listing.ownerId,
      ...(input.message ? { message: input.message } : {}),
      requestPhoneReveal: input.requestPhoneReveal,
    });
    if (!result.ok) {
      throw new AppError(409, 'STATE_CONFLICT', 'An active contact request already exists');
    }
    await this.interactions.createNotification({
      userId: listing.ownerId,
      eventType: 'contact_request_created',
      relatedId: result.contactRequest.id,
    });
    return { contactRequest: this.toContactRequestDto(result.contactRequest) };
  }

  async acceptContactRequest(
    user: AuthenticatedUser,
    contactRequestId: string,
    input: ContactRequestAcceptRequest,
  ) {
    this.requirePublisher(user);
    const result = await this.interactions.updateContactRequestDecision({
      id: contactRequestId,
      ownerId: user.id,
      status: 'accepted',
      accept: input,
    });
    if (!result.ok) throw decisionFailure(result.reason);
    const conversation = await this.interactions.createConversation({
      propertyId: result.contactRequest.propertyId,
      seekerId: result.contactRequest.seekerId,
      ownerId: result.contactRequest.ownerId,
      contactRequestId: result.contactRequest.id,
    });
    await this.interactions.createNotification({
      userId: result.contactRequest.seekerId,
      eventType: 'contact_request_accepted',
      relatedId: result.contactRequest.id,
    });
    if (input.responseMessage) {
      await this.interactions.createMessage({
        conversationId: conversation.id,
        senderId: user.id,
        type: 'text',
        text: input.responseMessage,
        advancePaymentDemand: containsAdvancePaymentDemand(input.responseMessage),
      });
    }
    return {
      contactRequest: this.toContactRequestDto(result.contactRequest),
      conversation: await this.toConversationDto(conversation, user.id),
    };
  }

  async declineContactRequest(
    user: AuthenticatedUser,
    contactRequestId: string,
    _input: ContactRequestDeclineRequest,
  ) {
    void _input;
    this.requirePublisher(user);
    const result = await this.interactions.updateContactRequestDecision({
      id: contactRequestId,
      ownerId: user.id,
      status: 'declined',
    });
    if (!result.ok) throw decisionFailure(result.reason);
    await this.interactions.createNotification({
      userId: result.contactRequest.seekerId,
      eventType: 'contact_request_declined',
      relatedId: result.contactRequest.id,
    });
    return { contactRequest: this.toContactRequestDto(result.contactRequest) };
  }

  async createConversation(user: AuthenticatedUser, input: ConversationCreateRequest) {
    this.requireSeeker(user);
    this.requireAge(user);
    const listing = await this.requireLiveListing(input.propertyId);
    this.rejectSelfInteraction(user, listing);
    await this.rejectBlocked(user.id, listing.ownerId);
    const conversation = await this.interactions.createConversation({
      propertyId: listing.id,
      seekerId: user.id,
      ownerId: listing.ownerId,
    });
    if (input.initialMessage) {
      await this.interactions.createMessage({
        conversationId: conversation.id,
        senderId: user.id,
        type: 'text',
        text: input.initialMessage,
        advancePaymentDemand: containsAdvancePaymentDemand(input.initialMessage),
      });
      await this.interactions.createNotification({
        userId: listing.ownerId,
        eventType: 'message_received',
        relatedId: conversation.id,
      });
    }
    return { conversation: await this.toConversationDto(conversation, user.id) };
  }

  async listConversations(user: AuthenticatedUser, input: ConversationListQuery) {
    const page = await this.interactions.listConversations({
      userId: user.id,
      ...(input.state ? { state: input.state } : {}),
      ...(input.cursor ? { cursor: input.cursor } : {}),
      limit: input.limit,
    });
    return {
      results: await Promise.all(
        page.results.map((conversation) => this.toConversationDto(conversation, user.id)),
      ),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  }

  async getConversation(user: AuthenticatedUser, conversationId: string) {
    const conversation = await this.requireConversationParticipant(user.id, conversationId);
    return { conversation: await this.toConversationDto(conversation, user.id) };
  }

  async listMessages(user: AuthenticatedUser, conversationId: string, input: MessageListQuery) {
    await this.requireConversationParticipant(user.id, conversationId);
    const page = await this.interactions.listMessages({
      conversationId,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      limit: input.limit,
    });
    return {
      messages: page.messages.map((message) => this.toMessageDto(message)),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  }

  async sendMessage(user: AuthenticatedUser, conversationId: string, input: MessageCreateRequest) {
    const conversation = await this.requireConversationParticipant(user.id, conversationId);
    if (conversation.state !== 'active') {
      throw new AppError(409, 'STATE_CONFLICT', 'Conversation is not active');
    }
    const otherUserId =
      conversation.ownerId === user.id ? conversation.seekerId : conversation.ownerId;
    await this.rejectBlocked(user.id, otherUserId);
    const text = input.type === 'quick_question' ? undefined : input.text;
    const message = await this.interactions.createMessage({
      conversationId,
      senderId: user.id,
      type: input.type,
      ...(text ? { text } : {}),
      ...(input.quickQuestionKey ? { quickQuestionKey: input.quickQuestionKey } : {}),
      advancePaymentDemand: containsAdvancePaymentDemand(text),
    });
    await this.interactions.createNotification({
      userId: otherUserId,
      eventType: 'message_received',
      relatedId: message.id,
    });
    return { message: this.toMessageDto(message) };
  }

  async markRead(user: AuthenticatedUser, conversationId: string, input: MessageReadRequest) {
    await this.requireConversationParticipant(user.id, conversationId);
    const conversation = await this.interactions.updateConversationRead({
      conversationId,
      userId: user.id,
      lastReadMessageId: input.lastReadMessageId,
    });
    if (!conversation) throw new AppError(404, 'NOT_FOUND', 'Conversation was not found');
    return { conversation: await this.toConversationDto(conversation, user.id) };
  }

  async endConversation(
    user: AuthenticatedUser,
    conversationId: string,
    input: ConversationEndRequest,
  ) {
    const result = await this.interactions.endConversation({
      conversationId,
      userId: user.id,
      reason: input.reason,
    });
    if (!result.ok) throw decisionFailure(result.reason);
    return { conversation: await this.toConversationDto(result.conversation, user.id) };
  }

  async blockUser(user: AuthenticatedUser, input: BlockCreateRequest) {
    if (input.blockedUserId === user.id) {
      throw new AppError(400, 'VALIDATION_FAILED', 'You cannot block yourself');
    }
    const block = await this.interactions.createBlock({
      blockerId: user.id,
      blockedUserId: input.blockedUserId,
      ...(input.reason ? { reason: input.reason } : {}),
    });
    await this.interactions.markConversationBlocked(user.id, input.blockedUserId);
    return { block: this.toBlockDto(block) };
  }

  async unblockUser(user: AuthenticatedUser, blockedUserId: string) {
    await this.interactions.removeBlock(user.id, blockedUserId);
    return { removed: true as const };
  }

  async createVisit(user: AuthenticatedUser, input: VisitRequestCreateRequest) {
    this.requireSeeker(user);
    this.requireAge(user);
    const listing = await this.requireLiveListing(input.propertyId);
    this.rejectSelfInteraction(user, listing);
    await this.rejectBlocked(user.id, listing.ownerId);
    const result = await this.interactions.createVisit({
      propertyId: listing.id,
      seekerId: user.id,
      ownerId: listing.ownerId,
      requestedWindows: input.dateWindows,
      visitorCount: input.visitorCount,
      ...(input.note ? { note: input.note } : {}),
    });
    if (!result.ok) {
      throw new AppError(409, 'STATE_CONFLICT', 'An active visit request already exists');
    }
    await this.interactions.createNotification({
      userId: listing.ownerId,
      eventType: 'visit_requested',
      relatedId: result.visit.id,
    });
    return { visit: this.toVisitDto(result.visit) };
  }

  async acceptVisit(user: AuthenticatedUser, visitId: string, input: VisitAcceptRequest) {
    this.requirePublisher(user);
    const result = await this.interactions.updateVisit({
      id: visitId,
      actorId: user.id,
      allowedStatuses: ['requested', 'proposed'],
      patch: { status: 'accepted', finalTime: input.finalTime, decidedAt: new Date() },
    });
    if (!result.ok) throw decisionFailure(result.reason);
    await this.interactions.createNotification({
      userId: result.visit.seekerId,
      eventType: 'visit_accepted',
      relatedId: result.visit.id,
    });
    return { visit: this.toVisitDto(result.visit) };
  }

  async proposeVisit(user: AuthenticatedUser, visitId: string, input: VisitProposeRequest) {
    this.requirePublisher(user);
    const result = await this.interactions.updateVisit({
      id: visitId,
      actorId: user.id,
      allowedStatuses: ['requested', 'proposed'],
      patch: {
        status: 'proposed',
        proposedWindows: input.proposedWindows,
        ...(input.note ? { note: input.note } : {}),
        decidedAt: new Date(),
      },
    });
    if (!result.ok) throw decisionFailure(result.reason);
    await this.interactions.createNotification({
      userId: result.visit.seekerId,
      eventType: 'visit_proposed',
      relatedId: result.visit.id,
    });
    return { visit: this.toVisitDto(result.visit) };
  }

  async cancelVisit(user: AuthenticatedUser, visitId: string, input: VisitCancelRequest) {
    const result = await this.interactions.updateVisit({
      id: visitId,
      actorId: user.id,
      allowedStatuses: ['requested', 'accepted', 'proposed'],
      patch: { status: 'cancelled', cancellationReason: input.reason, decidedAt: new Date() },
    });
    if (!result.ok) throw decisionFailure(result.reason);
    await this.interactions.createNotification({
      userId: result.visit.ownerId === user.id ? result.visit.seekerId : result.visit.ownerId,
      eventType: 'visit_cancelled',
      relatedId: result.visit.id,
    });
    return { visit: this.toVisitDto(result.visit) };
  }

  async completeVisit(user: AuthenticatedUser, visitId: string, input: VisitCompleteRequest) {
    const result = await this.interactions.updateVisit({
      id: visitId,
      actorId: user.id,
      allowedStatuses: ['accepted'],
      patch: { status: 'completed', completedAt: new Date(input.completedAt) },
    });
    if (!result.ok) throw decisionFailure(result.reason);
    await this.interactions.createNotification({
      userId: result.visit.ownerId === user.id ? result.visit.seekerId : result.visit.ownerId,
      eventType: 'visit_completed',
      relatedId: result.visit.id,
    });
    return { visit: this.toVisitDto(result.visit) };
  }

  async recordVisitOutcome(user: AuthenticatedUser, visitId: string, input: VisitOutcomeRequest) {
    const result = await this.interactions.updateVisit({
      id: visitId,
      actorId: user.id,
      allowedStatuses: ['completed'],
      patch: { outcome: input.outcome, ...(input.note ? { note: input.note } : {}) },
    });
    if (!result.ok) throw decisionFailure(result.reason);
    return { visit: this.toVisitDto(result.visit) };
  }

  async ownerLeadSummaries(
    ownerId: string,
    listings: StoredListing[],
  ): Promise<OwnerLeadSummaryDto[]> {
    const byListing = new Map(listings.map((listing) => [listing.id, listing]));
    const summaries = await this.interactions.ownerLeadSummaries(ownerId);
    return summaries
      .filter((summary) => byListing.has(summary.propertyId))
      .map((summary) =>
        OwnerLeadSummaryDtoSchema.parse({
          propertyId: summary.propertyId,
          ...(byListing.get(summary.propertyId)?.draft.title
            ? { title: byListing.get(summary.propertyId)?.draft.title }
            : {}),
          contactRequests: summary.contactRequests,
          pendingContactRequests: summary.pendingContactRequests,
          visitRequests: summary.visitRequests,
          upcomingVisits: summary.upcomingVisits,
          unreadMessages: summary.unreadMessages,
          ...(summary.lastActivityAt
            ? { lastActivityAt: summary.lastActivityAt.toISOString() }
            : {}),
        }),
      );
  }

  private async requireLiveListing(propertyId: string) {
    const listing = await this.listings.findLivePublicListingById(propertyId);
    if (!listing) throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    return listing;
  }

  private requireSeeker(user: AuthenticatedUser) {
    if (user.activeRole !== 'seeker' || !user.roles.includes('seeker')) {
      throw new AppError(403, 'FORBIDDEN', 'Switch to seeker mode before using this feature');
    }
  }

  private requirePublisher(user: AuthenticatedUser) {
    if (user.activeRole !== 'owner' && user.activeRole !== 'pg_manager') {
      throw new AppError(403, 'FORBIDDEN', 'Switch to owner or PG manager mode first');
    }
  }

  private requireAge(user: AuthenticatedUser) {
    if (!user.age18DeclaredAt) {
      throw new AppError(
        403,
        'AGE_DECLARATION_REQUIRED',
        'Please confirm you are at least 18 years old',
      );
    }
  }

  private rejectSelfInteraction(user: AuthenticatedUser, listing: StoredListing) {
    if (listing.ownerId === user.id) {
      throw new AppError(403, 'FORBIDDEN', 'You cannot create leads for your own listing');
    }
  }

  private async rejectBlocked(userA: string, userB: string) {
    if (await this.interactions.hasBlockBetween(userA, userB)) {
      throw new AppError(403, 'BLOCKED', 'This interaction is blocked');
    }
  }

  private async requireConversationParticipant(userId: string, conversationId: string) {
    const conversation = await this.interactions.getConversation(conversationId);
    if (!conversation || (conversation.ownerId !== userId && conversation.seekerId !== userId)) {
      throw new AppError(404, 'NOT_FOUND', 'Conversation was not found');
    }
    return conversation;
  }

  private toContactRequestDto(request: StoredContactRequest) {
    return ContactRequestDtoSchema.parse({
      id: request.id,
      propertyId: request.propertyId,
      seekerId: request.seekerId,
      ownerId: request.ownerId,
      status: request.status,
      ...(request.message ? { message: request.message } : {}),
      requestPhoneReveal: request.requestPhoneReveal,
      phoneRevealApproved: request.phoneRevealApproved,
      exactAddressShared: request.exactAddressShared,
      safetyWarning: this.env.SAFETY_WARNING_TEXT,
      createdAt: request.createdAt.toISOString(),
      updatedAt: request.updatedAt.toISOString(),
      ...(request.decidedAt ? { decidedAt: request.decidedAt.toISOString() } : {}),
    });
  }

  private async toConversationDto(conversation: StoredConversation, viewerId: string) {
    return ConversationDtoSchema.parse({
      id: conversation.id,
      propertyId: conversation.propertyId,
      seekerId: conversation.seekerId,
      ownerId: conversation.ownerId,
      state: conversation.state,
      ...(conversation.contactRequestId ? { contactRequestId: conversation.contactRequestId } : {}),
      ...(conversation.lastMessageAt
        ? { lastMessageAt: conversation.lastMessageAt.toISOString() }
        : {}),
      ...(conversation.readState[viewerId]?.lastReadMessageId
        ? { lastReadMessageId: conversation.readState[viewerId].lastReadMessageId }
        : {}),
      unreadCount: await this.interactions.countUnread(conversation, viewerId),
      safetyWarning: this.env.SAFETY_WARNING_TEXT,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
    });
  }

  private toMessageDto(message: StoredMessage) {
    return MessageDtoSchema.parse({
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      type: message.type,
      ...(message.text ? { text: message.text } : {}),
      ...(message.quickQuestionKey ? { quickQuestionKey: message.quickQuestionKey } : {}),
      advancePaymentDemand: message.advancePaymentDemand,
      ...(message.deliveredAt ? { deliveredAt: message.deliveredAt.toISOString() } : {}),
      readBy: message.readBy.map((read) => ({
        userId: read.userId,
        readAt: read.readAt.toISOString(),
      })),
      createdAt: message.createdAt.toISOString(),
    });
  }

  private toBlockDto(block: StoredBlock) {
    return BlockDtoSchema.parse({
      id: block.id,
      blockerId: block.blockerId,
      blockedUserId: block.blockedUserId,
      createdAt: block.createdAt.toISOString(),
    });
  }

  private toVisitDto(visit: StoredVisit) {
    return VisitDtoSchema.parse({
      id: visit.id,
      propertyId: visit.propertyId,
      seekerId: visit.seekerId,
      ownerId: visit.ownerId,
      status: visit.status,
      requestedWindows: visit.requestedWindows,
      ...(visit.proposedWindows ? { proposedWindows: visit.proposedWindows } : {}),
      ...(visit.finalTime ? { finalTime: visit.finalTime } : {}),
      visitorCount: visit.visitorCount,
      ...(visit.note ? { note: visit.note } : {}),
      ...(visit.cancellationReason ? { cancellationReason: visit.cancellationReason } : {}),
      ...(visit.outcome ? { outcome: visit.outcome } : {}),
      safetyWarning: this.env.SAFETY_WARNING_TEXT,
      createdAt: visit.createdAt.toISOString(),
      updatedAt: visit.updatedAt.toISOString(),
      ...(visit.decidedAt ? { decidedAt: visit.decidedAt.toISOString() } : {}),
      ...(visit.completedAt ? { completedAt: visit.completedAt.toISOString() } : {}),
    });
  }

  toNotificationDto(notification: StoredNotification) {
    return NotificationDtoSchema.parse({
      id: notification.id,
      userId: notification.userId,
      eventType: notification.eventType,
      status: notification.status,
      ...(notification.relatedId ? { relatedId: notification.relatedId } : {}),
      createdAt: notification.createdAt.toISOString(),
    });
  }
}

const decisionFailure = (reason: 'not_found_or_forbidden' | 'invalid_state') =>
  reason === 'not_found_or_forbidden'
    ? new AppError(404, 'NOT_FOUND', 'Record was not found')
    : new AppError(409, 'STATE_CONFLICT', 'Record is not in a supported state');

const containsAdvancePaymentDemand = (text: string | undefined) => {
  if (!text) return false;
  return /\b(advance|token|booking|deposit)\b.*\b(pay|send|transfer|upi|gpay|phonepe)\b/i.test(
    text,
  );
};
