import type {
  ContactRequestAcceptRequest,
  ContactRequestStatus,
  ConversationState,
  MessageType,
  NotificationType,
  QuickQuestionKey,
  VisitOutcome,
  VisitRequestStatus,
  VisitWindow,
} from '@rental/contracts';

export interface StoredContactRequest {
  id: string;
  propertyId: string;
  seekerId: string;
  ownerId: string;
  status: ContactRequestStatus;
  message?: string;
  requestPhoneReveal: boolean;
  phoneRevealApproved: boolean;
  exactAddressShared: boolean;
  createdAt: Date;
  updatedAt: Date;
  decidedAt?: Date;
}

export interface StoredConversation {
  id: string;
  propertyId: string;
  seekerId: string;
  ownerId: string;
  state: ConversationState;
  contactRequestId?: string;
  lastMessageAt?: Date;
  readState: Record<string, { lastReadMessageId: string; readAt: Date }>;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  senderId: string;
  type: MessageType;
  text?: string;
  quickQuestionKey?: QuickQuestionKey;
  advancePaymentDemand: boolean;
  deliveredAt?: Date;
  readBy: { userId: string; readAt: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredBlock {
  id: string;
  blockerId: string;
  blockedUserId: string;
  reason?: string;
  createdAt: Date;
}

export interface StoredVisit {
  id: string;
  propertyId: string;
  seekerId: string;
  ownerId: string;
  status: VisitRequestStatus;
  requestedWindows: VisitWindow[];
  proposedWindows?: VisitWindow[];
  finalTime?: VisitWindow;
  visitorCount: number;
  note?: string;
  cancellationReason?: string;
  outcome?: VisitOutcome;
  createdAt: Date;
  updatedAt: Date;
  decidedAt?: Date;
  completedAt?: Date;
}

export interface StoredNotification {
  id: string;
  userId: string;
  eventType: NotificationType;
  status: 'queued' | 'delivered' | 'failed';
  relatedId?: string;
  createdAt: Date;
}

export interface OwnerLeadSummary {
  propertyId: string;
  contactRequests: number;
  pendingContactRequests: number;
  visitRequests: number;
  upcomingVisits: number;
  unreadMessages: number;
  lastActivityAt?: Date;
}

export interface InteractionsRepository {
  createContactRequest(input: {
    propertyId: string;
    seekerId: string;
    ownerId: string;
    message?: string;
    requestPhoneReveal: boolean;
  }): Promise<
    { ok: true; contactRequest: StoredContactRequest } | { ok: false; reason: 'duplicate_active' }
  >;
  getContactRequest(id: string): Promise<StoredContactRequest | null>;
  updateContactRequestDecision(input: {
    id: string;
    ownerId: string;
    status: 'accepted' | 'declined';
    accept?: ContactRequestAcceptRequest;
  }): Promise<
    | { ok: true; contactRequest: StoredContactRequest }
    | { ok: false; reason: 'not_found_or_forbidden' | 'invalid_state' }
  >;
  findConversationByParticipants(input: {
    propertyId: string;
    seekerId: string;
    ownerId: string;
  }): Promise<StoredConversation | null>;
  createConversation(input: {
    propertyId: string;
    seekerId: string;
    ownerId: string;
    contactRequestId?: string;
  }): Promise<StoredConversation>;
  getConversation(id: string): Promise<StoredConversation | null>;
  listConversations(input: {
    userId: string;
    state?: ConversationState;
    cursor?: string;
    limit: number;
  }): Promise<{ results: StoredConversation[]; nextCursor?: string }>;
  updateConversationRead(input: {
    conversationId: string;
    userId: string;
    lastReadMessageId: string;
  }): Promise<StoredConversation | null>;
  endConversation(input: {
    conversationId: string;
    userId: string;
    reason: string;
  }): Promise<
    | { ok: true; conversation: StoredConversation }
    | { ok: false; reason: 'not_found_or_forbidden' | 'invalid_state' }
  >;
  markConversationBlocked(userA: string, userB: string): Promise<void>;
  createMessage(input: {
    conversationId: string;
    senderId: string;
    type: MessageType;
    text?: string;
    quickQuestionKey?: QuickQuestionKey;
    advancePaymentDemand: boolean;
  }): Promise<StoredMessage>;
  listMessages(input: {
    conversationId: string;
    cursor?: string;
    limit: number;
  }): Promise<{ messages: StoredMessage[]; nextCursor?: string }>;
  countUnread(conversation: StoredConversation, userId: string): Promise<number>;
  hasBlockBetween(userA: string, userB: string): Promise<boolean>;
  createBlock(input: {
    blockerId: string;
    blockedUserId: string;
    reason?: string;
  }): Promise<StoredBlock>;
  removeBlock(blockerId: string, blockedUserId: string): Promise<void>;
  createVisit(input: {
    propertyId: string;
    seekerId: string;
    ownerId: string;
    requestedWindows: VisitWindow[];
    visitorCount: number;
    note?: string;
  }): Promise<{ ok: true; visit: StoredVisit } | { ok: false; reason: 'duplicate_active' }>;
  getVisit(id: string): Promise<StoredVisit | null>;
  updateVisit(input: {
    id: string;
    actorId: string;
    patch: Partial<StoredVisit>;
    allowedStatuses: VisitRequestStatus[];
  }): Promise<
    | { ok: true; visit: StoredVisit }
    | { ok: false; reason: 'not_found_or_forbidden' | 'invalid_state' }
  >;
  createNotification(input: {
    userId: string;
    eventType: NotificationType;
    relatedId?: string;
  }): Promise<StoredNotification>;
  ownerLeadSummaries(ownerId: string): Promise<OwnerLeadSummary[]>;
}
