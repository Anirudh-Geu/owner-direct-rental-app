import { opaqueId } from '../auth/hash.js';
import {
  type InteractionsRepository,
  type OwnerLeadSummary,
  type StoredBlock,
  type StoredContactRequest,
  type StoredConversation,
  type StoredMessage,
  type StoredNotification,
  type StoredVisit,
} from './repository.js';

export class InMemoryInteractionsRepository implements InteractionsRepository {
  private readonly contactRequests = new Map<string, StoredContactRequest>();
  private readonly conversations = new Map<string, StoredConversation>();
  private readonly messages = new Map<string, StoredMessage>();
  private readonly blocks = new Map<string, StoredBlock>();
  private readonly visits = new Map<string, StoredVisit>();
  private readonly notifications = new Map<string, StoredNotification>();

  async createContactRequest(input: Parameters<InteractionsRepository['createContactRequest']>[0]) {
    const duplicate = [...this.contactRequests.values()].find(
      (request) =>
        request.propertyId === input.propertyId &&
        request.seekerId === input.seekerId &&
        (request.status === 'pending' || request.status === 'accepted'),
    );
    if (duplicate) return { ok: false as const, reason: 'duplicate_active' as const };
    const now = new Date();
    const contactRequest: StoredContactRequest = {
      id: opaqueId(),
      propertyId: input.propertyId,
      seekerId: input.seekerId,
      ownerId: input.ownerId,
      status: 'pending',
      ...(input.message ? { message: input.message } : {}),
      requestPhoneReveal: input.requestPhoneReveal,
      phoneRevealApproved: false,
      exactAddressShared: false,
      createdAt: now,
      updatedAt: now,
    };
    this.contactRequests.set(contactRequest.id, contactRequest);
    return { ok: true as const, contactRequest };
  }

  async getContactRequest(id: string) {
    return this.contactRequests.get(id) ?? null;
  }

  async updateContactRequestDecision(
    input: Parameters<InteractionsRepository['updateContactRequestDecision']>[0],
  ) {
    const current = this.contactRequests.get(input.id);
    if (!current || current.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (current.status !== 'pending')
      return { ok: false as const, reason: 'invalid_state' as const };
    const now = new Date();
    const updated: StoredContactRequest = {
      ...current,
      status: input.status,
      phoneRevealApproved: input.status === 'accepted' && input.accept?.sharePhone === true,
      exactAddressShared: input.status === 'accepted' && input.accept?.shareExactAddress === true,
      updatedAt: now,
      decidedAt: now,
    };
    this.contactRequests.set(updated.id, updated);
    return { ok: true as const, contactRequest: updated };
  }

  async findConversationByParticipants(
    input: Parameters<InteractionsRepository['findConversationByParticipants']>[0],
  ) {
    return (
      [...this.conversations.values()].find(
        (conversation) =>
          conversation.propertyId === input.propertyId &&
          conversation.seekerId === input.seekerId &&
          conversation.ownerId === input.ownerId,
      ) ?? null
    );
  }

  async createConversation(input: Parameters<InteractionsRepository['createConversation']>[0]) {
    const existing = await this.findConversationByParticipants(input);
    if (existing) return existing;
    const now = new Date();
    const conversation: StoredConversation = {
      id: opaqueId(),
      propertyId: input.propertyId,
      seekerId: input.seekerId,
      ownerId: input.ownerId,
      state: 'active',
      ...(input.contactRequestId ? { contactRequestId: input.contactRequestId } : {}),
      readState: {},
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(conversation.id, conversation);
    return conversation;
  }

  async getConversation(id: string) {
    return this.conversations.get(id) ?? null;
  }

  async listConversations(input: Parameters<InteractionsRepository['listConversations']>[0]) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const sorted = [...this.conversations.values()]
      .filter(
        (conversation) =>
          (conversation.seekerId === input.userId || conversation.ownerId === input.userId) &&
          (!input.state || conversation.state === input.state),
      )
      .sort((a, b) => activityTime(b) - activityTime(a) || b.id.localeCompare(a.id));
    const page = cursor
      ? sorted.filter(
          (conversation) =>
            new Date(activityTime(conversation)).toISOString() < cursor.createdAt ||
            (new Date(activityTime(conversation)).toISOString() === cursor.createdAt &&
              conversation.id < cursor.id),
        )
      : sorted;
    const results = page.slice(0, input.limit);
    const last = results.at(-1);
    return {
      results,
      ...(page.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async updateConversationRead(
    input: Parameters<InteractionsRepository['updateConversationRead']>[0],
  ) {
    const current = this.conversations.get(input.conversationId);
    if (!current) return null;
    const now = new Date();
    const updated = {
      ...current,
      readState: {
        ...current.readState,
        [input.userId]: { lastReadMessageId: input.lastReadMessageId, readAt: now },
      },
      updatedAt: now,
    };
    this.conversations.set(updated.id, updated);
    return updated;
  }

  async endConversation(input: Parameters<InteractionsRepository['endConversation']>[0]) {
    const current = this.conversations.get(input.conversationId);
    if (!current || (current.ownerId !== input.userId && current.seekerId !== input.userId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (current.state !== 'active') return { ok: false as const, reason: 'invalid_state' as const };
    const updated = { ...current, state: 'ended' as const, updatedAt: new Date() };
    this.conversations.set(updated.id, updated);
    return { ok: true as const, conversation: updated };
  }

  async markConversationBlocked(userA: string, userB: string) {
    for (const conversation of this.conversations.values()) {
      const pair =
        (conversation.ownerId === userA && conversation.seekerId === userB) ||
        (conversation.ownerId === userB && conversation.seekerId === userA);
      if (pair) {
        this.conversations.set(conversation.id, {
          ...conversation,
          state: 'blocked',
          updatedAt: new Date(),
        });
      }
    }
  }

  async createMessage(input: Parameters<InteractionsRepository['createMessage']>[0]) {
    const now = new Date();
    const message: StoredMessage = {
      id: opaqueId(),
      conversationId: input.conversationId,
      senderId: input.senderId,
      type: input.type,
      ...(input.text ? { text: input.text } : {}),
      ...(input.quickQuestionKey ? { quickQuestionKey: input.quickQuestionKey } : {}),
      advancePaymentDemand: input.advancePaymentDemand,
      deliveredAt: now,
      readBy: [{ userId: input.senderId, readAt: now }],
      createdAt: now,
      updatedAt: now,
    };
    this.messages.set(message.id, message);
    const conversation = this.conversations.get(input.conversationId);
    if (conversation) {
      this.conversations.set(conversation.id, {
        ...conversation,
        lastMessageAt: now,
        updatedAt: now,
      });
    }
    return message;
  }

  async listMessages(input: Parameters<InteractionsRepository['listMessages']>[0]) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const sorted = [...this.messages.values()]
      .filter((message) => message.conversationId === input.conversationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    const page = cursor
      ? sorted.filter(
          (message) =>
            message.createdAt.toISOString() < cursor.createdAt ||
            (message.createdAt.toISOString() === cursor.createdAt && message.id < cursor.id),
        )
      : sorted;
    const messages = page.slice(0, input.limit);
    const last = messages.at(-1);
    return {
      messages,
      ...(page.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async countUnread(conversation: StoredConversation, userId: string) {
    const lastRead = conversation.readState[userId]?.lastReadMessageId;
    const messages = [...this.messages.values()]
      .filter((message) => message.conversationId === conversation.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const lastReadIndex = lastRead ? messages.findIndex((message) => message.id === lastRead) : -1;
    return messages.slice(lastReadIndex + 1).filter((message) => message.senderId !== userId)
      .length;
  }

  async hasBlockBetween(userA: string, userB: string) {
    return this.blocks.has(blockKey(userA, userB)) || this.blocks.has(blockKey(userB, userA));
  }

  async createBlock(input: Parameters<InteractionsRepository['createBlock']>[0]) {
    const key = blockKey(input.blockerId, input.blockedUserId);
    const existing = this.blocks.get(key);
    if (existing) return existing;
    const block: StoredBlock = { id: opaqueId(), ...input, createdAt: new Date() };
    this.blocks.set(key, block);
    return block;
  }

  async removeBlock(blockerId: string, blockedUserId: string) {
    this.blocks.delete(blockKey(blockerId, blockedUserId));
  }

  async createVisit(input: Parameters<InteractionsRepository['createVisit']>[0]) {
    const duplicate = [...this.visits.values()].find(
      (visit) =>
        visit.propertyId === input.propertyId &&
        visit.seekerId === input.seekerId &&
        ['requested', 'accepted', 'proposed'].includes(visit.status),
    );
    if (duplicate) return { ok: false as const, reason: 'duplicate_active' as const };
    const now = new Date();
    const visit: StoredVisit = {
      id: opaqueId(),
      propertyId: input.propertyId,
      seekerId: input.seekerId,
      ownerId: input.ownerId,
      status: 'requested',
      requestedWindows: input.requestedWindows,
      visitorCount: input.visitorCount,
      ...(input.note ? { note: input.note } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.visits.set(visit.id, visit);
    return { ok: true as const, visit };
  }

  async getVisit(id: string) {
    return this.visits.get(id) ?? null;
  }

  async updateVisit(input: Parameters<InteractionsRepository['updateVisit']>[0]) {
    const current = this.visits.get(input.id);
    if (!current || (current.ownerId !== input.actorId && current.seekerId !== input.actorId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (!input.allowedStatuses.includes(current.status)) {
      return { ok: false as const, reason: 'invalid_state' as const };
    }
    const updated = { ...current, ...input.patch, updatedAt: new Date() };
    this.visits.set(updated.id, updated);
    return { ok: true as const, visit: updated };
  }

  async createNotification(input: Parameters<InteractionsRepository['createNotification']>[0]) {
    const notification: StoredNotification = {
      id: opaqueId(),
      userId: input.userId,
      eventType: input.eventType,
      status: 'queued',
      ...(input.relatedId ? { relatedId: input.relatedId } : {}),
      createdAt: new Date(),
    };
    this.notifications.set(notification.id, notification);
    return notification;
  }

  async ownerLeadSummaries(ownerId: string) {
    const summaries = new Map<string, OwnerLeadSummary>();
    const ensure = (propertyId: string) => {
      const current = summaries.get(propertyId);
      if (current) return current;
      const created: OwnerLeadSummary = {
        propertyId,
        contactRequests: 0,
        pendingContactRequests: 0,
        visitRequests: 0,
        upcomingVisits: 0,
        unreadMessages: 0,
      };
      summaries.set(propertyId, created);
      return created;
    };
    for (const request of this.contactRequests.values()) {
      if (request.ownerId !== ownerId) continue;
      const summary = ensure(request.propertyId);
      summary.contactRequests += 1;
      if (request.status === 'pending') summary.pendingContactRequests += 1;
      summary.lastActivityAt = latest(summary.lastActivityAt, request.updatedAt);
    }
    for (const visit of this.visits.values()) {
      if (visit.ownerId !== ownerId) continue;
      const summary = ensure(visit.propertyId);
      summary.visitRequests += 1;
      if (visit.status === 'accepted' || visit.status === 'proposed') summary.upcomingVisits += 1;
      summary.lastActivityAt = latest(summary.lastActivityAt, visit.updatedAt);
    }
    for (const conversation of this.conversations.values()) {
      if (conversation.ownerId !== ownerId) continue;
      const summary = ensure(conversation.propertyId);
      summary.unreadMessages += await this.countUnread(conversation, ownerId);
      summary.lastActivityAt = latest(summary.lastActivityAt, conversation.updatedAt);
    }
    return [...summaries.values()].sort(
      (a, b) => (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0),
    );
  }
}

const blockKey = (blockerId: string, blockedUserId: string) => `${blockerId}:${blockedUserId}`;

const latest = (current: Date | undefined, candidate: Date) =>
  !current || candidate > current ? candidate : current;

const activityTime = (conversation: StoredConversation) =>
  (conversation.lastMessageAt ?? conversation.updatedAt).getTime();

const encodeCursor = (record: {
  id: string;
  createdAt?: Date;
  updatedAt?: Date;
  lastMessageAt?: Date;
}) =>
  Buffer.from(
    JSON.stringify({
      v: 1,
      createdAt: (
        record.lastMessageAt ??
        record.updatedAt ??
        record.createdAt ??
        new Date(0)
      ).toISOString(),
      id: record.id,
    }),
    'utf8',
  ).toString('base64url');

const decodeCursor = (cursor: string): { createdAt: string; id: string } => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      createdAt?: unknown;
      id?: unknown;
    };
    if (
      parsed.v === 1 &&
      typeof parsed.createdAt === 'string' &&
      Number.isFinite(Date.parse(parsed.createdAt)) &&
      typeof parsed.id === 'string' &&
      /^[A-Za-z0-9._:-]+$/.test(parsed.id)
    ) {
      return { createdAt: parsed.createdAt, id: parsed.id };
    }
  } catch {
    throw new Error('Cursor is invalid');
  }
  throw new Error('Cursor is invalid');
};
