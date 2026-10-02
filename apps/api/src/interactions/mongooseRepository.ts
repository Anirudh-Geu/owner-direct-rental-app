import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import type {
  ContactRequestStatus,
  ConversationState,
  MessageType,
  NotificationType,
  QuickQuestionKey,
  VisitOutcome,
  VisitRequestStatus,
  VisitWindow,
} from '@rental/contracts';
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

interface ContactRequestDocument {
  _id: Types.ObjectId;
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

interface ConversationDocument {
  _id: Types.ObjectId;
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

interface MessageDocument {
  _id: Types.ObjectId;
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

interface BlockDocument {
  _id: Types.ObjectId;
  blockerId: string;
  blockedUserId: string;
  reason?: string;
  createdAt: Date;
}

interface VisitDocument {
  _id: Types.ObjectId;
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

interface NotificationDocument {
  _id: Types.ObjectId;
  userId: string;
  eventType: NotificationType;
  status: 'queued' | 'delivered' | 'failed';
  relatedId?: string;
  createdAt: Date;
}

const contactStatuses = ['pending', 'accepted', 'declined', 'cancelled'] as const;
const conversationStates = ['active', 'ended', 'blocked'] as const;
const messageTypes = ['text', 'quick_question', 'system'] as const;
const quickQuestionKeys = [
  'publisher_role_confirm',
  'brokerage_confirm',
  'availability_confirm',
  'complete_monthly_cost',
  'visit_request',
  'exact_location_request',
] as const;
const visitStatuses = [
  'requested',
  'accepted',
  'proposed',
  'cancelled',
  'declined',
  'completed',
] as const;
const visitOutcomes = ['unsuitable', 'considering', 'applied', 'moved_in', 'safety_issue'] as const;
const notificationTypes = [
  'contact_request_created',
  'contact_request_accepted',
  'contact_request_declined',
  'message_received',
  'visit_requested',
  'visit_accepted',
  'visit_proposed',
  'visit_cancelled',
  'visit_completed',
] as const;

const visitWindowSchema = new Schema(
  {
    startsAt: { type: String, required: true },
    endsAt: { type: String, required: true },
  },
  { _id: false },
);

const contactRequestSchema = new Schema<ContactRequestDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    seekerId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    status: { type: String, enum: contactStatuses, required: true, index: true },
    message: { type: String, maxlength: 500 },
    requestPhoneReveal: { type: Boolean, required: true, default: false },
    phoneRevealApproved: { type: Boolean, required: true, default: false },
    exactAddressShared: { type: Boolean, required: true, default: false },
    decidedAt: Date,
  },
  { timestamps: true, collection: 'contactRequests' },
);
contactRequestSchema.index(
  { propertyId: 1, seekerId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['pending', 'accepted'] } } },
);
contactRequestSchema.index({ ownerId: 1, status: 1, createdAt: -1 });
contactRequestSchema.index({ seekerId: 1, createdAt: -1 });

const conversationSchema = new Schema<ConversationDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    seekerId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    state: { type: String, enum: conversationStates, required: true, index: true },
    contactRequestId: String,
    lastMessageAt: Date,
    readState: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: 'conversations' },
);
conversationSchema.index({ propertyId: 1, seekerId: 1, ownerId: 1 }, { unique: true });
conversationSchema.index({ seekerId: 1, lastMessageAt: -1 });
conversationSchema.index({ ownerId: 1, lastMessageAt: -1 });
conversationSchema.index({ state: 1, lastMessageAt: -1 });

const messageSchema = new Schema<MessageDocument>(
  {
    conversationId: { type: String, required: true, index: true },
    senderId: { type: String, required: true, index: true },
    type: { type: String, enum: messageTypes, required: true },
    text: { type: String, maxlength: 1000 },
    quickQuestionKey: { type: String, enum: quickQuestionKeys },
    advancePaymentDemand: { type: Boolean, required: true, default: false, index: true },
    deliveredAt: Date,
    readBy: {
      type: [{ userId: String, readAt: Date }],
      default: [],
    },
  },
  { timestamps: true, collection: 'messages' },
);
messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, createdAt: -1 });

const blockSchema = new Schema<BlockDocument>(
  {
    blockerId: { type: String, required: true, index: true },
    blockedUserId: { type: String, required: true, index: true },
    reason: { type: String, maxlength: 300 },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'blocks' },
);
blockSchema.index({ blockerId: 1, blockedUserId: 1 }, { unique: true });
blockSchema.index({ blockedUserId: 1, createdAt: -1 });

const visitSchema = new Schema<VisitDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    seekerId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    status: { type: String, enum: visitStatuses, required: true, index: true },
    requestedWindows: { type: [visitWindowSchema], required: true },
    proposedWindows: { type: [visitWindowSchema] },
    finalTime: visitWindowSchema,
    visitorCount: { type: Number, required: true, min: 1, max: 8 },
    note: { type: String, maxlength: 500 },
    cancellationReason: { type: String, maxlength: 300 },
    outcome: { type: String, enum: visitOutcomes },
    decidedAt: Date,
    completedAt: Date,
  },
  { timestamps: true, collection: 'visitRequests' },
);
visitSchema.index({ propertyId: 1, status: 1, createdAt: -1 });
visitSchema.index({ seekerId: 1, status: 1, createdAt: -1 });
visitSchema.index({ ownerId: 1, status: 1, 'finalTime.startsAt': 1 });

const notificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: String, required: true, index: true },
    eventType: { type: String, enum: notificationTypes, required: true, index: true },
    status: { type: String, enum: ['queued', 'delivered', 'failed'], required: true, index: true },
    relatedId: String,
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'notifications' },
);
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ status: 1, createdAt: 1 });

export const getInteractionModels = () => ({
  ContactRequest:
    (mongoose.models.ContactRequest as Model<ContactRequestDocument> | undefined) ??
    model<ContactRequestDocument>('ContactRequest', contactRequestSchema),
  Conversation:
    (mongoose.models.Conversation as Model<ConversationDocument> | undefined) ??
    model<ConversationDocument>('Conversation', conversationSchema),
  Message:
    (mongoose.models.Message as Model<MessageDocument> | undefined) ??
    model<MessageDocument>('Message', messageSchema),
  Block:
    (mongoose.models.Block as Model<BlockDocument> | undefined) ??
    model<BlockDocument>('Block', blockSchema),
  Visit:
    (mongoose.models.VisitRequest as Model<VisitDocument> | undefined) ??
    model<VisitDocument>('VisitRequest', visitSchema),
  Notification:
    (mongoose.models.Notification as Model<NotificationDocument> | undefined) ??
    model<NotificationDocument>('Notification', notificationSchema),
});

export class MongooseInteractionsRepository implements InteractionsRepository {
  private readonly models = getInteractionModels();

  async createContactRequest(input: Parameters<InteractionsRepository['createContactRequest']>[0]) {
    try {
      const record = await this.models.ContactRequest.create(input);
      return { ok: true as const, contactRequest: toStoredContactRequest(record.toObject()) };
    } catch (error) {
      if (isDuplicateKeyError(error))
        return { ok: false as const, reason: 'duplicate_active' as const };
      throw error;
    }
  }

  async getContactRequest(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.ContactRequest.findById(
      id,
    ).lean<ContactRequestDocument | null>();
    return record ? toStoredContactRequest(record) : null;
  }

  async updateContactRequestDecision(
    input: Parameters<InteractionsRepository['updateContactRequestDecision']>[0],
  ) {
    if (!Types.ObjectId.isValid(input.id))
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    const patch =
      input.status === 'accepted'
        ? {
            status: input.status,
            phoneRevealApproved: input.accept?.sharePhone === true,
            exactAddressShared: input.accept?.shareExactAddress === true,
            decidedAt: new Date(),
          }
        : { status: input.status, decidedAt: new Date() };
    const record = await this.models.ContactRequest.findOneAndUpdate(
      { _id: input.id, ownerId: input.ownerId, status: 'pending' },
      { $set: patch },
      { new: true, runValidators: true },
    ).lean<ContactRequestDocument | null>();
    if (record) return { ok: true as const, contactRequest: toStoredContactRequest(record) };
    const existing = await this.models.ContactRequest.findOne({
      _id: input.id,
      ownerId: input.ownerId,
    })
      .select({ status: 1 })
      .lean<Pick<ContactRequestDocument, 'status'> | null>();
    return existing
      ? { ok: false as const, reason: 'invalid_state' as const }
      : { ok: false as const, reason: 'not_found_or_forbidden' as const };
  }

  async findConversationByParticipants(
    input: Parameters<InteractionsRepository['findConversationByParticipants']>[0],
  ) {
    const record = await this.models.Conversation.findOne(
      input,
    ).lean<ConversationDocument | null>();
    return record ? toStoredConversation(record) : null;
  }

  async createConversation(input: Parameters<InteractionsRepository['createConversation']>[0]) {
    try {
      const record = await this.models.Conversation.create({
        ...input,
        state: 'active',
        readState: {},
      });
      return toStoredConversation(record.toObject());
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.findConversationByParticipants(input);
      if (!existing) throw error;
      return existing;
    }
  }

  async getConversation(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.Conversation.findById(id).lean<ConversationDocument | null>();
    return record ? toStoredConversation(record) : null;
  }

  async listConversations(input: Parameters<InteractionsRepository['listConversations']>[0]) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const records = await this.models.Conversation.find({
      $or: [{ seekerId: input.userId }, { ownerId: input.userId }],
      ...(input.state ? { state: input.state } : {}),
      ...(cursor ? cursorFilter(cursor) : {}),
    })
      .sort({ lastMessageAt: -1, updatedAt: -1, _id: -1 })
      .limit(input.limit + 1)
      .lean<ConversationDocument[]>();
    const page = records.slice(0, input.limit);
    const last = page.at(-1);
    return {
      results: page.map(toStoredConversation),
      ...(records.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async updateConversationRead(
    input: Parameters<InteractionsRepository['updateConversationRead']>[0],
  ) {
    if (!Types.ObjectId.isValid(input.conversationId)) return null;
    const record = await this.models.Conversation.findByIdAndUpdate(
      input.conversationId,
      {
        $set: {
          [`readState.${input.userId}`]: {
            lastReadMessageId: input.lastReadMessageId,
            readAt: new Date(),
          },
        },
      },
      { new: true },
    ).lean<ConversationDocument | null>();
    return record ? toStoredConversation(record) : null;
  }

  async endConversation(input: Parameters<InteractionsRepository['endConversation']>[0]) {
    if (!Types.ObjectId.isValid(input.conversationId))
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    const record = await this.models.Conversation.findOneAndUpdate(
      {
        _id: input.conversationId,
        state: 'active',
        $or: [{ seekerId: input.userId }, { ownerId: input.userId }],
      },
      { $set: { state: 'ended' } },
      { new: true },
    ).lean<ConversationDocument | null>();
    if (record) return { ok: true as const, conversation: toStoredConversation(record) };
    const existing = await this.models.Conversation.exists({
      _id: input.conversationId,
      $or: [{ seekerId: input.userId }, { ownerId: input.userId }],
    });
    return existing
      ? { ok: false as const, reason: 'invalid_state' as const }
      : { ok: false as const, reason: 'not_found_or_forbidden' as const };
  }

  async markConversationBlocked(userA: string, userB: string) {
    await this.models.Conversation.updateMany(
      {
        $or: [
          { ownerId: userA, seekerId: userB },
          { ownerId: userB, seekerId: userA },
        ],
      },
      { $set: { state: 'blocked' } },
    );
  }

  async createMessage(input: Parameters<InteractionsRepository['createMessage']>[0]) {
    const now = new Date();
    const record = await this.models.Message.create({
      ...input,
      deliveredAt: now,
      readBy: [{ userId: input.senderId, readAt: now }],
    });
    await this.models.Conversation.updateOne(
      { _id: input.conversationId },
      { $set: { lastMessageAt: now } },
    );
    return toStoredMessage(record.toObject());
  }

  async listMessages(input: Parameters<InteractionsRepository['listMessages']>[0]) {
    const cursor = input.cursor ? decodeCursor(input.cursor) : undefined;
    const records = await this.models.Message.find({
      conversationId: input.conversationId,
      ...(cursor ? cursorFilter(cursor, 'createdAt') : {}),
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(input.limit + 1)
      .lean<MessageDocument[]>();
    const page = records.slice(0, input.limit);
    const last = page.at(-1);
    return {
      messages: page.map(toStoredMessage),
      ...(records.length > input.limit && last ? { nextCursor: encodeCursor(last) } : {}),
    };
  }

  async countUnread(conversation: StoredConversation, userId: string) {
    const lastRead = conversation.readState[userId]?.lastReadMessageId;
    const query: Record<string, unknown> = {
      conversationId: conversation.id,
      senderId: { $ne: userId },
    };
    if (lastRead && Types.ObjectId.isValid(lastRead)) {
      const readMessage = await this.models.Message.findById(lastRead)
        .select({ createdAt: 1 })
        .lean<Pick<MessageDocument, 'createdAt'> | null>();
      if (readMessage) query.createdAt = { $gt: readMessage.createdAt };
    }
    return this.models.Message.countDocuments(query);
  }

  async hasBlockBetween(userA: string, userB: string) {
    return Boolean(
      await this.models.Block.exists({
        $or: [
          { blockerId: userA, blockedUserId: userB },
          { blockerId: userB, blockedUserId: userA },
        ],
      }),
    );
  }

  async createBlock(input: Parameters<InteractionsRepository['createBlock']>[0]) {
    try {
      const record = await this.models.Block.create(input);
      return toStoredBlock(record.toObject());
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await this.models.Block.findOne({
        blockerId: input.blockerId,
        blockedUserId: input.blockedUserId,
      }).lean<BlockDocument | null>();
      if (!existing) throw error;
      return toStoredBlock(existing);
    }
  }

  async removeBlock(blockerId: string, blockedUserId: string) {
    await this.models.Block.deleteOne({ blockerId, blockedUserId });
  }

  async createVisit(input: Parameters<InteractionsRepository['createVisit']>[0]) {
    const duplicate = await this.models.Visit.exists({
      propertyId: input.propertyId,
      seekerId: input.seekerId,
      status: { $in: ['requested', 'accepted', 'proposed'] },
    });
    if (duplicate) return { ok: false as const, reason: 'duplicate_active' as const };
    const record = await this.models.Visit.create({ ...input, status: 'requested' });
    return { ok: true as const, visit: toStoredVisit(record.toObject()) };
  }

  async getVisit(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.Visit.findById(id).lean<VisitDocument | null>();
    return record ? toStoredVisit(record) : null;
  }

  async updateVisit(input: Parameters<InteractionsRepository['updateVisit']>[0]) {
    if (!Types.ObjectId.isValid(input.id))
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    const record = await this.models.Visit.findOneAndUpdate(
      {
        _id: input.id,
        status: { $in: input.allowedStatuses },
        $or: [{ seekerId: input.actorId }, { ownerId: input.actorId }],
      },
      { $set: input.patch },
      { new: true, runValidators: true },
    ).lean<VisitDocument | null>();
    if (record) return { ok: true as const, visit: toStoredVisit(record) };
    const existing = await this.models.Visit.exists({
      _id: input.id,
      $or: [{ seekerId: input.actorId }, { ownerId: input.actorId }],
    });
    return existing
      ? { ok: false as const, reason: 'invalid_state' as const }
      : { ok: false as const, reason: 'not_found_or_forbidden' as const };
  }

  async createNotification(input: Parameters<InteractionsRepository['createNotification']>[0]) {
    const record = await this.models.Notification.create({ ...input, status: 'queued' });
    return toStoredNotification(record.toObject());
  }

  async ownerLeadSummaries(ownerId: string): Promise<OwnerLeadSummary[]> {
    const [contacts, visits, conversations] = await Promise.all([
      this.models.ContactRequest.find({ ownerId }).lean<ContactRequestDocument[]>(),
      this.models.Visit.find({ ownerId }).lean<VisitDocument[]>(),
      this.models.Conversation.find({ ownerId }).lean<ConversationDocument[]>(),
    ]);
    const summaries = new Map<string, OwnerLeadSummary>();
    const ensure = (propertyId: string) => {
      const existing = summaries.get(propertyId);
      if (existing) return existing;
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
    contacts.forEach((contact) => {
      const summary = ensure(contact.propertyId);
      summary.contactRequests += 1;
      if (contact.status === 'pending') summary.pendingContactRequests += 1;
      summary.lastActivityAt = latest(summary.lastActivityAt, contact.updatedAt);
    });
    visits.forEach((visit) => {
      const summary = ensure(visit.propertyId);
      summary.visitRequests += 1;
      if (visit.status === 'accepted' || visit.status === 'proposed') summary.upcomingVisits += 1;
      summary.lastActivityAt = latest(summary.lastActivityAt, visit.updatedAt);
    });
    for (const conversation of conversations) {
      const stored = toStoredConversation(conversation);
      const summary = ensure(conversation.propertyId);
      summary.unreadMessages += await this.countUnread(stored, ownerId);
      summary.lastActivityAt = latest(summary.lastActivityAt, conversation.updatedAt);
    }
    return [...summaries.values()].sort(
      (a, b) => (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0),
    );
  }
}

const toStoredContactRequest = (record: ContactRequestDocument): StoredContactRequest => ({
  id: record._id.toString(),
  propertyId: record.propertyId,
  seekerId: record.seekerId,
  ownerId: record.ownerId,
  status: record.status,
  ...(record.message ? { message: record.message } : {}),
  requestPhoneReveal: record.requestPhoneReveal,
  phoneRevealApproved: record.phoneRevealApproved,
  exactAddressShared: record.exactAddressShared,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  ...(record.decidedAt ? { decidedAt: record.decidedAt } : {}),
});

const toStoredConversation = (record: ConversationDocument): StoredConversation => ({
  id: record._id.toString(),
  propertyId: record.propertyId,
  seekerId: record.seekerId,
  ownerId: record.ownerId,
  state: record.state,
  ...(record.contactRequestId ? { contactRequestId: record.contactRequestId } : {}),
  ...(record.lastMessageAt ? { lastMessageAt: record.lastMessageAt } : {}),
  readState: record.readState ?? {},
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const toStoredMessage = (record: MessageDocument): StoredMessage => ({
  id: record._id.toString(),
  conversationId: record.conversationId,
  senderId: record.senderId,
  type: record.type,
  ...(record.text ? { text: record.text } : {}),
  ...(record.quickQuestionKey ? { quickQuestionKey: record.quickQuestionKey } : {}),
  advancePaymentDemand: record.advancePaymentDemand,
  ...(record.deliveredAt ? { deliveredAt: record.deliveredAt } : {}),
  readBy: record.readBy ?? [],
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const toStoredBlock = (record: BlockDocument): StoredBlock => ({
  id: record._id.toString(),
  blockerId: record.blockerId,
  blockedUserId: record.blockedUserId,
  ...(record.reason ? { reason: record.reason } : {}),
  createdAt: record.createdAt,
});

const toStoredVisit = (record: VisitDocument): StoredVisit => ({
  id: record._id.toString(),
  propertyId: record.propertyId,
  seekerId: record.seekerId,
  ownerId: record.ownerId,
  status: record.status,
  requestedWindows: record.requestedWindows,
  ...(record.proposedWindows ? { proposedWindows: record.proposedWindows } : {}),
  ...(record.finalTime ? { finalTime: record.finalTime } : {}),
  visitorCount: record.visitorCount,
  ...(record.note ? { note: record.note } : {}),
  ...(record.cancellationReason ? { cancellationReason: record.cancellationReason } : {}),
  ...(record.outcome ? { outcome: record.outcome } : {}),
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  ...(record.decidedAt ? { decidedAt: record.decidedAt } : {}),
  ...(record.completedAt ? { completedAt: record.completedAt } : {}),
});

const toStoredNotification = (record: NotificationDocument): StoredNotification => ({
  id: record._id.toString(),
  userId: record.userId,
  eventType: record.eventType,
  status: record.status,
  ...(record.relatedId ? { relatedId: record.relatedId } : {}),
  createdAt: record.createdAt,
});

const encodeCursor = (record: {
  _id: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
  lastMessageAt?: Date;
}) =>
  Buffer.from(
    JSON.stringify({
      v: 1,
      at: (
        record.lastMessageAt ??
        record.updatedAt ??
        record.createdAt ??
        new Date(0)
      ).toISOString(),
      id: record._id.toString(),
    }),
    'utf8',
  ).toString('base64url');

const decodeCursor = (cursor: string): { at: Date; id: Types.ObjectId } => {
  const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
    v?: unknown;
    at?: unknown;
    id?: unknown;
  };
  if (
    parsed.v !== 1 ||
    typeof parsed.at !== 'string' ||
    !Number.isFinite(Date.parse(parsed.at)) ||
    typeof parsed.id !== 'string' ||
    !Types.ObjectId.isValid(parsed.id)
  ) {
    throw new Error('Cursor is invalid');
  }
  return { at: new Date(parsed.at), id: new Types.ObjectId(parsed.id) };
};

const cursorFilter = (cursor: ReturnType<typeof decodeCursor>, field = 'updatedAt') => ({
  $or: [{ [field]: { $lt: cursor.at } }, { [field]: cursor.at, _id: { $lt: cursor.id } }],
});

const latest = (current: Date | undefined, candidate: Date) =>
  !current || candidate > current ? candidate : current;

const isDuplicateKeyError = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
