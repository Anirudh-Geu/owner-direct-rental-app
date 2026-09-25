import mongoose, {
  Schema,
  Types,
  model,
  type FilterQuery,
  type Model,
  type PipelineStage,
} from 'mongoose';
import {
  type AdminListingReviewDecision,
  type AdminListingReviewFilters,
  type AdminListingReviewReasonCode,
  type ListingEditSubmitResult,
  listingCategories,
  listingStates,
  type AutomatedListingCheckReasonCode,
  type ListingRequiredFieldSource,
  type ListingSubmissionResult,
  type ListingCategory,
  type ListingState,
  type PublicListingQuery,
  type PublicMapQuery,
  type PublisherRole,
} from '@rental/contracts';
import { opaqueId } from '../auth/hash.js';
import { getMediaModels, toStoredMediaAsset } from '../media/mongooseRepository.js';
import { fingerprintForListing } from './fingerprints.js';
import { InvalidPublicListingCursorError, InvalidReviewCursorError } from './repository.js';
import type {
  ListingDraftData,
  ListingRepository,
  ListingDuplicateSignals,
  ListingReviewDecisionPersistResult,
  ListingReviewDecisionStoredResult,
  ListingEditPersistResult,
  ListingEditStoredResult,
  ListingReviewSnapshot,
  StoredAutomatedCheckRun,
  StoredListingAuditEvent,
  StoredPublisherDeclaration,
  StoredReviewDecision,
  ListingSubmissionStoredResult,
  StoredListing,
  StoredInventoryUnit,
  StoredPendingListingRevision,
} from './repository.js';

interface PropertyDocument {
  _id: Types.ObjectId;
  ownerId: string;
  managerIds: string[];
  category: ListingCategory;
  publisherRole: PublisherRole;
  status: ListingState;
  draft: ListingDraftData;
  visibility: 'private' | 'public_approx_area';
  version: number;
  createIdempotencyKey?: string;
  declarationId?: string;
  latestAutomatedCheckRunId?: string;
  pendingRevision?: PendingListingRevisionDocument;
  submittedAt?: Date;
  liveAt?: Date;
  freshness?: {
    lastConfirmedAt?: Date;
    nextConfirmationDueAt?: Date;
    staleSuppressedAt?: Date;
  };
  location?: {
    approximatePoint?: { type: 'Point'; coordinates: [number, number] };
    city?: string;
    locality?: string;
    state?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

interface PendingListingRevisionDocument {
  id: string;
  status: 'automated_check' | 'manual_review' | 'changes_required' | 'rejected';
  draft: ListingDraftData;
  category: ListingCategory;
  baseVersion: number;
  revisionVersion: number;
  changedFields: {
    path: string;
    classification: 'harmless' | 'material' | 'prohibited';
    beforeSummary?: string;
    afterSummary?: string;
  }[];
  automatedCheckRunId?: string;
  checkResult?: 'passed_publish' | 'manual_review' | 'changes_required';
  reasonCodes: string[];
  messages: string[];
  proposedFingerprint?: {
    listingId: string;
    ownerId: string;
    category: ListingCategory;
    normalizedAddressHash: string;
    contentFingerprintHash: string;
    unitFingerprintHash: string;
    createdAt: Date;
  };
  previousFingerprint?: {
    listingId: string;
    ownerId: string;
    category: ListingCategory;
    normalizedAddressHash: string;
    contentFingerprintHash: string;
    unitFingerprintHash: string;
    createdAt: Date;
  };
  submittedAt: Date;
  updatedAt: Date;
  supersededAt?: Date;
}

interface UnitDocument {
  _id: Types.ObjectId;
  propertyId: string;
  ownerId: string;
  status: 'draft' | 'available' | 'occupied' | 'paused';
  roomType?: string;
  occupancy?: number;
  totalBeds?: number;
  availableBeds?: number;
  rentOverrideRupees?: number;
  genderPolicy?: 'male' | 'female' | 'any' | 'family' | 'other';
  version: number;
  availabilityDate?: string;
  createdAt: Date;
  updatedAt: Date;
}

interface PublisherDeclarationDocument {
  _id: Types.ObjectId;
  userId: string;
  propertyId: string;
  publisherRole: PublisherRole;
  declarationTextVersion: string;
  declarationTextHash: string;
  declaredAge18: boolean;
  declaredNoBrokerage: boolean;
  termsVersion: string;
  acceptedAt: Date;
  ipHash?: string;
  deviceHash?: string;
}

interface AutomatedCheckDocument {
  _id: Types.ObjectId;
  runId: string;
  propertyId: string;
  triggeredBy: string;
  trigger: 'submit' | 'edit' | 'renew' | 'report' | 'scheduled';
  revisionId?: string;
  result: 'passed_publish' | 'manual_review' | 'changes_required';
  reasonCodes: string[];
  evidence: Record<string, unknown>;
  messages: string[];
  createdAt: Date;
}

interface ListingReviewDecisionIdempotencyDocument {
  _id: Types.ObjectId;
  key: string;
  actorId: string;
  listingId: string;
  requestFingerprint: string;
  status: 'in_progress' | 'stored';
  result?: ListingReviewDecisionStoredResult;
  createdAt: Date;
  updatedAt: Date;
}

interface ListingSubmissionIdempotencyDocument {
  _id: Types.ObjectId;
  key: string;
  ownerId: string;
  listingId: string;
  requestFingerprint: string;
  status: 'in_progress' | 'stored';
  result?: ListingSubmissionStoredResult;
  createdAt: Date;
  updatedAt: Date;
}

interface ListingEditIdempotencyDocument {
  _id: Types.ObjectId;
  key: string;
  ownerId: string;
  listingId: string;
  requestFingerprint: string;
  status: 'in_progress' | 'stored';
  result?: ListingEditStoredResult;
  createdAt: Date;
  updatedAt: Date;
}

interface ListingFingerprintGuardDocument {
  _id: Types.ObjectId;
  listingId: string;
  ownerId: string;
  category: ListingCategory;
  normalizedAddressHash: string;
  contentFingerprintHash: string;
  unitFingerprintHash: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ListingSubmissionAttemptLedgerDocument {
  _id: Types.ObjectId;
  ownerId: string;
  attempts: Date[];
  createdAt: Date;
  updatedAt: Date;
}

interface ReviewDecisionDocument {
  _id: Types.ObjectId;
  targetType: 'property' | 'media' | 'report' | 'appeal' | 'user';
  targetId: string;
  reviewerId: string;
  decision:
    | 'approve'
    | 'request_changes'
    | 'reject'
    | 'approved'
    | 'changes_required'
    | 'rejected'
    | 'hidden'
    | 'suspended'
    | 'restored'
    | 'upheld'
    | 'overturned';
  standardizedReason: string;
  notes?: string;
  fromStatus?: ListingState;
  toStatus?: ListingState;
  listingVersion?: number;
  correlationId?: string;
  linkedDecisionId?: string;
  retainUntil?: Date;
  createdAt: Date;
}

interface ListingAuditEventDocument {
  _id: Types.ObjectId;
  propertyId: string;
  actorId: string;
  action:
    | 'draft_created'
    | 'draft_autosaved'
    | 'state_transition_requested'
    | 'state_transition_rejected'
    | 'state_transitioned'
    | 'publisher_declaration_recorded'
    | 'automated_check_completed'
    | 'moderation_decision_applied'
    | 'edit_revision_created'
    | 'edit_revision_rejected'
    | 'edit_revision_applied'
    | 'edit_revision_cancelled'
    | 'owner_operation_applied'
    | 'inventory_unit_created'
    | 'inventory_unit_updated'
    | 'inventory_unit_deleted'
    | 'stale_suppressed';
  fromStatus?: ListingState;
  toStatus?: ListingState;
  version: number;
  reasonCodes: string[];
  correlationId?: string;
  safeMetadata?: Record<string, unknown>;
  createdAt: Date;
}

const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], required: true },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

const publisherRoles = ['property_owner', 'pg_manager'] as const;
const visibilityValues = ['private', 'public_approx_area'] as const;
const unitStatuses = ['draft', 'available', 'occupied', 'paused'] as const;
const automatedCheckTriggers = ['submit', 'edit', 'renew', 'report', 'scheduled'] as const;
const automatedCheckResults = [
  'passed_publish',
  'manual_review',
  'changes_required',
  'rejected',
] as const;
const reviewTargetTypes = ['property', 'media', 'report', 'appeal', 'user'] as const;
const reviewDecisions = [
  'approve',
  'request_changes',
  'reject',
  'approved',
  'changes_required',
  'rejected',
  'hidden',
  'suspended',
  'restored',
  'upheld',
  'overturned',
] as const;
const auditActions = [
  'draft_created',
  'draft_autosaved',
  'state_transition_requested',
  'state_transition_rejected',
  'state_transitioned',
  'publisher_declaration_recorded',
  'automated_check_completed',
  'moderation_decision_applied',
  'edit_revision_created',
  'edit_revision_rejected',
  'edit_revision_applied',
  'edit_revision_cancelled',
  'owner_operation_applied',
  'inventory_unit_created',
  'inventory_unit_updated',
  'inventory_unit_deleted',
  'stale_suppressed',
] as const;

const changedFieldSchema = new Schema(
  {
    path: { type: String, required: true },
    classification: {
      type: String,
      enum: ['harmless', 'material', 'prohibited'],
      required: true,
    },
    beforeSummary: String,
    afterSummary: String,
  },
  { _id: false },
);

const pendingRevisionSchema = new Schema<PendingListingRevisionDocument>(
  {
    id: { type: String, required: true },
    status: {
      type: String,
      enum: ['automated_check', 'manual_review', 'changes_required', 'rejected'],
      required: true,
      index: true,
    },
    draft: { type: Schema.Types.Mixed, required: true },
    category: { type: String, enum: listingCategories, required: true },
    baseVersion: { type: Number, required: true, min: 1 },
    revisionVersion: { type: Number, required: true, min: 1 },
    changedFields: { type: [changedFieldSchema], default: [] },
    automatedCheckRunId: String,
    checkResult: { type: String, enum: ['passed_publish', 'manual_review', 'changes_required'] },
    reasonCodes: { type: [String], default: [] },
    messages: { type: [String], default: [] },
    proposedFingerprint: { type: Schema.Types.Mixed },
    previousFingerprint: { type: Schema.Types.Mixed },
    submittedAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    supersededAt: Date,
  },
  { _id: false },
);

const propertySchema = new Schema<PropertyDocument>(
  {
    ownerId: { type: String, required: true, index: true },
    managerIds: { type: [String], default: [] },
    category: { type: String, enum: listingCategories, required: true, index: true },
    publisherRole: { type: String, enum: publisherRoles, required: true },
    status: { type: String, enum: listingStates, required: true, index: true },
    draft: { type: Schema.Types.Mixed, required: true },
    visibility: { type: String, enum: visibilityValues, required: true, default: 'private' },
    version: { type: Number, required: true, min: 1 },
    createIdempotencyKey: String,
    declarationId: String,
    latestAutomatedCheckRunId: String,
    pendingRevision: pendingRevisionSchema,
    submittedAt: Date,
    liveAt: Date,
    freshness: {
      lastConfirmedAt: Date,
      nextConfirmationDueAt: Date,
      staleSuppressedAt: Date,
    },
    location: {
      approximatePoint: pointSchema,
      city: String,
      locality: String,
      state: String,
    },
  },
  { timestamps: true, collection: 'properties', minimize: false },
);
propertySchema.index({ ownerId: 1, status: 1, updatedAt: -1 });
propertySchema.index({ status: 1, category: 1, updatedAt: -1 });
propertySchema.index({ status: 1, category: 1, submittedAt: 1, _id: 1 });
propertySchema.index({ status: 1, category: 1, submittedAt: -1, _id: -1 });
propertySchema.index({ status: 1, 'location.city': 1, category: 1 });
propertySchema.index({ status: 1, updatedAt: -1, _id: -1 });
propertySchema.index({ status: 1, updatedAt: 1, _id: 1 });
propertySchema.index({ status: 1, 'draft.cost.baseRentRupees': 1, updatedAt: -1, _id: -1 });
propertySchema.index({ status: 1, 'draft.details.availabilityDate': 1, updatedAt: -1, _id: -1 });
propertySchema.index({ status: 1, 'draft.amenities': 1, updatedAt: -1, _id: -1 });
propertySchema.index(
  {
    'draft.title': 'text',
    'draft.description': 'text',
    'draft.amenities': 'text',
    'location.city': 'text',
    'location.locality': 'text',
    'location.state': 'text',
    'draft.location.publicLocationLabel': 'text',
  },
  {
    name: 'public_listing_text',
    weights: {
      'draft.title': 8,
      'draft.location.publicLocationLabel': 5,
      'location.locality': 4,
      'location.city': 3,
      'draft.amenities': 2,
      'draft.description': 1,
    },
  },
);
propertySchema.index({ 'location.approximatePoint': '2dsphere' });
propertySchema.index({ ownerId: 1, createIdempotencyKey: 1 }, { unique: true, sparse: true });
propertySchema.index({ _id: 1, ownerId: 1, version: 1 });
propertySchema.index({ latestAutomatedCheckRunId: 1 }, { sparse: true });
propertySchema.index({ 'pendingRevision.status': 1, category: 1, submittedAt: 1, _id: 1 });
propertySchema.index({
  'pendingRevision.status': 1,
  'pendingRevision.category': 1,
  'pendingRevision.submittedAt': 1,
  _id: 1,
});
propertySchema.index({
  'pendingRevision.status': 1,
  'pendingRevision.category': 1,
  'pendingRevision.submittedAt': -1,
  _id: -1,
});
propertySchema.index({ _id: 1, ownerId: 1, 'pendingRevision.id': 1 });

const unitSchema = new Schema<UnitDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    status: { type: String, enum: unitStatuses, required: true, index: true },
    roomType: String,
    occupancy: Number,
    totalBeds: Number,
    availableBeds: Number,
    rentOverrideRupees: Number,
    genderPolicy: { type: String, enum: ['male', 'female', 'any', 'family', 'other'] },
    version: { type: Number, required: true, min: 1 },
    availabilityDate: String,
  },
  { timestamps: true, collection: 'units' },
);
unitSchema.index({ propertyId: 1, status: 1 });
unitSchema.index({ propertyId: 1, roomType: 1 });
unitSchema.index({ status: 1, availabilityDate: 1, availableBeds: -1 });

const publisherDeclarationSchema = new Schema<PublisherDeclarationDocument>(
  {
    userId: { type: String, required: true, index: true },
    propertyId: { type: String, required: true, index: true },
    publisherRole: { type: String, enum: publisherRoles, required: true },
    declarationTextVersion: { type: String, required: true, index: true },
    declarationTextHash: { type: String, required: true },
    declaredAge18: { type: Boolean, required: true },
    declaredNoBrokerage: { type: Boolean, required: true },
    termsVersion: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
    ipHash: String,
    deviceHash: String,
  },
  { collection: 'publisherDeclarations' },
);

const automatedCheckSchema = new Schema<AutomatedCheckDocument>(
  {
    runId: { type: String, required: true, unique: true },
    propertyId: { type: String, required: true, index: true },
    triggeredBy: { type: String, required: true },
    trigger: { type: String, enum: automatedCheckTriggers, required: true },
    revisionId: String,
    result: { type: String, enum: automatedCheckResults, required: true, index: true },
    reasonCodes: { type: [String], default: [] },
    evidence: { type: Schema.Types.Mixed, required: true, default: {} },
    messages: { type: [String], default: [] },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'automatedCheckRuns' },
);
automatedCheckSchema.index({ propertyId: 1, createdAt: -1 });
automatedCheckSchema.index({ propertyId: 1, revisionId: 1 }, { sparse: true });
automatedCheckSchema.index({ result: 1, createdAt: -1 });
automatedCheckSchema.index({ reasonCodes: 1, _id: 1 });

const submissionIdempotencySchema = new Schema<ListingSubmissionIdempotencyDocument>(
  {
    key: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    listingId: { type: String, required: true, index: true },
    requestFingerprint: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'stored'], required: true },
    result: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'listingSubmissionIdempotencyKeys' },
);
submissionIdempotencySchema.index({ key: 1 }, { unique: true });
submissionIdempotencySchema.index({ ownerId: 1, listingId: 1, updatedAt: -1 });

const listingEditIdempotencySchema = new Schema<ListingEditIdempotencyDocument>(
  {
    key: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    listingId: { type: String, required: true, index: true },
    requestFingerprint: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'stored'], required: true },
    result: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'listingEditIdempotencyKeys' },
);
listingEditIdempotencySchema.index({ key: 1 }, { unique: true });
listingEditIdempotencySchema.index({ ownerId: 1, listingId: 1, updatedAt: -1 });

const listingReviewDecisionIdempotencySchema = new Schema<ListingReviewDecisionIdempotencyDocument>(
  {
    key: { type: String, required: true },
    actorId: { type: String, required: true, index: true },
    listingId: { type: String, required: true, index: true },
    requestFingerprint: { type: String, required: true },
    status: { type: String, enum: ['in_progress', 'stored'], required: true },
    result: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'listingReviewDecisionIdempotencyKeys' },
);
listingReviewDecisionIdempotencySchema.index({ key: 1 }, { unique: true });
listingReviewDecisionIdempotencySchema.index({ actorId: 1, listingId: 1, updatedAt: -1 });

const listingFingerprintGuardSchema = new Schema<ListingFingerprintGuardDocument>(
  {
    listingId: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    category: { type: String, enum: listingCategories, required: true, index: true },
    normalizedAddressHash: { type: String, required: true, index: true },
    contentFingerprintHash: { type: String, required: true, index: true },
    unitFingerprintHash: { type: String, required: true, index: true },
  },
  { timestamps: true, collection: 'listingFingerprintGuards' },
);
listingFingerprintGuardSchema.index({ listingId: 1 }, { unique: true });
listingFingerprintGuardSchema.index(
  {
    normalizedAddressHash: 1,
    contentFingerprintHash: 1,
    unitFingerprintHash: 1,
  },
  { unique: true },
);

const listingSubmissionAttemptLedgerSchema = new Schema<ListingSubmissionAttemptLedgerDocument>(
  {
    ownerId: { type: String, required: true },
    attempts: { type: [Date], default: [] },
  },
  { timestamps: true, collection: 'listingSubmissionAttemptLedgers' },
);
listingSubmissionAttemptLedgerSchema.index({ ownerId: 1 }, { unique: true });
listingSubmissionAttemptLedgerSchema.index({ attempts: 1 });

const reviewDecisionSchema = new Schema<ReviewDecisionDocument>(
  {
    targetType: { type: String, enum: reviewTargetTypes, required: true, index: true },
    targetId: { type: String, required: true, index: true },
    reviewerId: { type: String, required: true, index: true },
    decision: { type: String, enum: reviewDecisions, required: true, index: true },
    standardizedReason: { type: String, required: true },
    notes: String,
    fromStatus: { type: String, enum: listingStates },
    toStatus: { type: String, enum: listingStates },
    listingVersion: Number,
    correlationId: String,
    linkedDecisionId: String,
    retainUntil: Date,
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'reviewDecisions' },
);
reviewDecisionSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
reviewDecisionSchema.index({ reviewerId: 1, createdAt: -1 });
reviewDecisionSchema.index({ targetType: 1, targetId: 1, decision: 1, createdAt: -1 });
reviewDecisionSchema.index({ retainUntil: 1 });

const listingAuditEventSchema = new Schema<ListingAuditEventDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    actorId: { type: String, required: true, index: true },
    action: { type: String, enum: auditActions, required: true, index: true },
    fromStatus: { type: String, enum: listingStates },
    toStatus: { type: String, enum: listingStates },
    version: { type: Number, required: true },
    reasonCodes: { type: [String], default: [] },
    correlationId: String,
    safeMetadata: { type: Schema.Types.Mixed },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'listingAuditEvents' },
);
listingAuditEventSchema.index({ propertyId: 1, createdAt: -1 });
listingAuditEventSchema.index({ actorId: 1, createdAt: -1 });

export const getListingModels = () => ({
  Property:
    (mongoose.models.Property as Model<PropertyDocument> | undefined) ??
    model<PropertyDocument>('Property', propertySchema),
  Unit:
    (mongoose.models.Unit as Model<UnitDocument> | undefined) ??
    model<UnitDocument>('Unit', unitSchema),
  PublisherDeclaration:
    (mongoose.models.PublisherDeclaration as Model<PublisherDeclarationDocument> | undefined) ??
    model<PublisherDeclarationDocument>('PublisherDeclaration', publisherDeclarationSchema),
  AutomatedCheck:
    (mongoose.models.AutomatedCheck as Model<AutomatedCheckDocument> | undefined) ??
    model<AutomatedCheckDocument>('AutomatedCheck', automatedCheckSchema),
  ListingSubmissionIdempotency:
    (mongoose.models.ListingSubmissionIdempotency as
      Model<ListingSubmissionIdempotencyDocument> | undefined) ??
    model<ListingSubmissionIdempotencyDocument>(
      'ListingSubmissionIdempotency',
      submissionIdempotencySchema,
    ),
  ListingEditIdempotency:
    (mongoose.models.ListingEditIdempotency as Model<ListingEditIdempotencyDocument> | undefined) ??
    model<ListingEditIdempotencyDocument>('ListingEditIdempotency', listingEditIdempotencySchema),
  ListingReviewDecisionIdempotency:
    (mongoose.models.ListingReviewDecisionIdempotency as
      Model<ListingReviewDecisionIdempotencyDocument> | undefined) ??
    model<ListingReviewDecisionIdempotencyDocument>(
      'ListingReviewDecisionIdempotency',
      listingReviewDecisionIdempotencySchema,
    ),
  ListingFingerprintGuard:
    (mongoose.models.ListingFingerprintGuard as
      Model<ListingFingerprintGuardDocument> | undefined) ??
    model<ListingFingerprintGuardDocument>(
      'ListingFingerprintGuard',
      listingFingerprintGuardSchema,
    ),
  ListingSubmissionAttemptLedger:
    (mongoose.models.ListingSubmissionAttemptLedger as
      Model<ListingSubmissionAttemptLedgerDocument> | undefined) ??
    model<ListingSubmissionAttemptLedgerDocument>(
      'ListingSubmissionAttemptLedger',
      listingSubmissionAttemptLedgerSchema,
    ),
  ReviewDecision:
    (mongoose.models.ReviewDecision as Model<ReviewDecisionDocument> | undefined) ??
    model<ReviewDecisionDocument>('ReviewDecision', reviewDecisionSchema),
  ListingAuditEvent:
    (mongoose.models.ListingAuditEvent as Model<ListingAuditEventDocument> | undefined) ??
    model<ListingAuditEventDocument>('ListingAuditEvent', listingAuditEventSchema),
});

export class MongooseListingRepository implements ListingRepository {
  private readonly models = getListingModels();
  private readonly mediaModels = getMediaModels();

  constructor(
    private readonly faults: {
      failSubmitBeforeIdempotencyStore?: () => boolean;
      failEditBeforeIdempotencyStore?: () => boolean;
      failReviewDecisionBeforeIdempotencyStore?: () => boolean;
      editNow?: () => Date;
      submissionNow?: () => Date;
    } = {},
  ) {}

  async createListing(input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>) {
    const record = await this.models.Property.create({
      ...input,
      visibility: 'private',
      location: locationIndexFields(input.draft),
    });
    await this.models.ListingAuditEvent.create({
      propertyId: record._id.toString(),
      actorId: input.ownerId,
      action: 'draft_created',
      toStatus: input.status,
      version: input.version,
    });
    return toStoredListing(record.toObject());
  }

  async findListingById(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.Property.findById(id).lean<PropertyDocument | null>();
    return record ? toStoredListing(record) : null;
  }

  async findLivePublicListingById(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.Property.findOne({
      _id: id,
      status: 'live',
    }).lean<PropertyDocument | null>();
    return record ? toStoredListing(record) : null;
  }

  async listPublicListings(input: PublicListingQuery) {
    const filter = publicMongoFilter(input);
    const cursor = input.cursor ? decodePublicCursor(input.cursor) : undefined;
    if (cursor && cursor.sort !== input.sort) throw new InvalidPublicListingCursorError();

    if (input.sort === 'relevance' && input.q) {
      const pipeline: PipelineStage[] = [
        { $match: { ...filter, $text: { $search: input.q } } },
        { $addFields: { searchScore: { $meta: 'textScore' } } },
      ];
      if (cursor) {
        pipeline.push({ $match: relevanceCursorMatch(cursor) });
      }
      pipeline.push(
        { $sort: { searchScore: -1, updatedAt: -1, _id: -1 } },
        { $limit: input.limit + 1 },
      );
      const records = await this.models.Property.aggregate<
        PropertyDocument & { searchScore: number }
      >(pipeline).collation({ locale: 'en', strength: 2 });
      const page = records.slice(0, input.limit);
      const last = page.at(-1);
      return {
        results: page.map(toStoredListing),
        ...(records.length > input.limit && last
          ? {
              nextCursor: encodePublicCursor({
                id: last._id.toString(),
                sort: input.sort,
                updatedAt: last.updatedAt,
                score: last.searchScore,
              }),
            }
          : {}),
      };
    }

    const records = await this.models.Property.find({
      ...filter,
      ...(input.q ? { $text: { $search: input.q } } : {}),
      ...(cursor ? publicCursorFilter(cursor, input.sort) : {}),
    })
      .sort(publicSort(input.sort))
      .limit(input.limit + 1)
      .collation({ locale: 'en', strength: 2 })
      .lean<PropertyDocument[]>();
    const page = records.slice(0, input.limit);
    const last = page.at(-1);
    return {
      results: page.map(toStoredListing),
      ...(records.length > input.limit && last
        ? {
            nextCursor: encodePublicCursor({
              id: last._id.toString(),
              sort: input.sort,
              updatedAt: last.updatedAt,
              score: 0,
            }),
          }
        : {}),
    };
  }

  async listPublicMapListings(input: PublicMapQuery) {
    const filter = {
      ...publicMongoFilter(input),
      'location.approximatePoint': { $exists: true },
      ...mapBoundingFilter(input),
    };
    if (
      input.latitude !== undefined &&
      input.longitude !== undefined &&
      input.radiusKm !== undefined
    ) {
      const [firstStage, ...restStages] = nearMapPipeline(input, filter);
      if (!firstStage) return [];
      const records = await this.models.Property.aggregate<PropertyDocument>([
        firstStage,
        ...restStages,
        { $sort: { updatedAt: -1, _id: -1 } },
        { $limit: input.limit },
      ]).collation({ locale: 'en', strength: 2 });
      return records.map(toStoredListing);
    }
    const records = await this.models.Property.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(input.limit)
      .collation({ locale: 'en', strength: 2 })
      .lean<PropertyDocument[]>();
    return records.map(toStoredListing);
  }

  async findListingByCreateIdempotencyKey(ownerId: string, key: string) {
    const record = await this.models.Property.findOne({
      ownerId,
      createIdempotencyKey: key,
    }).lean<PropertyDocument | null>();
    return record ? toStoredListing(record) : null;
  }

  async listListingsForOwner(ownerId: string) {
    const records = await this.models.Property.find({ ownerId })
      .sort({ updatedAt: -1 })
      .lean<PropertyDocument[]>();
    return records.map(toStoredListing);
  }

  async updateListingOperationalState(
    input: Parameters<ListingRepository['updateListingOperationalState']>[0],
  ) {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    const nextStatus = statusForOwnerOperation(input.operation);
    const set: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: input.now,
    };
    if (input.operation === 'renew' || input.operation === 'republish') {
      set['freshness.lastConfirmedAt'] = input.now;
      set['freshness.nextConfirmationDueAt'] = input.nextConfirmationDueAt;
      set['freshness.staleSuppressedAt'] = undefined;
      set.liveAt = input.now;
      if (input.availabilityDate) set['draft.details.availabilityDate'] = input.availabilityDate;
    }
    const record = await this.models.Property.findOneAndUpdate(
      {
        _id: input.listingId,
        ownerId: input.ownerId,
        status: { $in: allowedOwnerOperationStatuses[input.operation] },
        version: input.expectedVersion,
      },
      { $set: set, $inc: { version: 1 } },
      { new: true, runValidators: true },
    ).lean<PropertyDocument | null>();
    if (!record) {
      const current = await this.models.Property.findById(input.listingId)
        .select({ ownerId: 1, status: 1, version: 1 })
        .lean<Pick<PropertyDocument, 'ownerId' | 'status' | 'version'> | null>();
      if (!current || current.ownerId !== input.ownerId) {
        return { ok: false as const, reason: 'not_found_or_forbidden' as const };
      }
      if (!allowedOwnerOperationStatuses[input.operation].includes(current.status as never)) {
        return {
          ok: false as const,
          reason: 'invalid_state' as const,
          currentStatus: current.status,
        };
      }
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }
    await this.models.ListingAuditEvent.create({
      propertyId: input.listingId,
      actorId: input.ownerId,
      action: 'owner_operation_applied',
      fromStatus: record.status === nextStatus ? undefined : record.status,
      toStatus: nextStatus,
      version: record.version,
      reasonCodes: [input.operation],
      correlationId: input.correlationId,
      safeMetadata: { operation: input.operation, reasonProvided: Boolean(input.reason) },
      createdAt: input.now,
    });
    return { ok: true as const, listing: toStoredListing(record) };
  }

  async listInventoryUnits(ownerId: string, listingId: string) {
    if (!Types.ObjectId.isValid(listingId)) return [];
    const records = await this.models.Unit.find({ ownerId, propertyId: listingId })
      .sort({ createdAt: 1, _id: 1 })
      .lean<UnitDocument[]>();
    return records.map(toStoredInventoryUnit);
  }

  async createInventoryUnit(input: Parameters<ListingRepository['createInventoryUnit']>[0]) {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    const listing = await this.models.Property.findById(input.listingId)
      .select({ ownerId: 1, status: 1, version: 1 })
      .lean<Pick<PropertyDocument, 'ownerId' | 'status' | 'version'> | null>();
    if (!listing || listing.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (!['live', 'paused', 'occupied', 'expired'].includes(listing.status)) {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: listing.status,
      };
    }
    if (listing.version !== input.expectedListingVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: listing.version,
      };
    }
    const record = await this.models.Unit.create({
      propertyId: input.listingId,
      ownerId: input.ownerId,
      status: input.unit.status,
      roomType: input.unit.roomType,
      occupancy: input.unit.occupancy,
      totalBeds: input.unit.totalBeds,
      availableBeds: input.unit.availableBeds,
      rentOverrideRupees: input.unit.rentOverrideRupees,
      availabilityDate: input.unit.availabilityDate,
      genderPolicy: input.unit.genderPolicy,
      version: 1,
    });
    await this.models.ListingAuditEvent.create({
      propertyId: input.listingId,
      actorId: input.ownerId,
      action: 'inventory_unit_created',
      version: listing.version,
      reasonCodes: [],
    });
    return { ok: true as const, unit: toStoredInventoryUnit(record.toObject()) };
  }

  async updateInventoryUnit(input: Parameters<ListingRepository['updateInventoryUnit']>[0]) {
    if (!Types.ObjectId.isValid(input.unitId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    const { expectedVersion, ...patch } = input.patch;
    const record = await this.models.Unit.findOneAndUpdate(
      {
        _id: input.unitId,
        ownerId: input.ownerId,
        propertyId: input.listingId,
        version: expectedVersion,
      },
      {
        $set: {
          ...definedOnly(patch),
        },
        $inc: { version: 1 },
      },
      { new: true, runValidators: true },
    ).lean<UnitDocument | null>();
    if (!record) {
      const current = await this.models.Unit.findById(input.unitId)
        .select({ ownerId: 1, propertyId: 1, version: 1 })
        .lean<Pick<UnitDocument, 'ownerId' | 'propertyId' | 'version'> | null>();
      if (!current || current.ownerId !== input.ownerId || current.propertyId !== input.listingId) {
        return { ok: false as const, reason: 'not_found_or_forbidden' as const };
      }
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }
    await this.models.ListingAuditEvent.create({
      propertyId: input.listingId,
      actorId: input.ownerId,
      action: 'inventory_unit_updated',
      version: record.version,
      reasonCodes: [],
    });
    return { ok: true as const, unit: toStoredInventoryUnit(record) };
  }

  async deleteInventoryUnit(input: Parameters<ListingRepository['deleteInventoryUnit']>[0]) {
    if (!Types.ObjectId.isValid(input.unitId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    const record = await this.models.Unit.findOneAndDelete({
      _id: input.unitId,
      ownerId: input.ownerId,
      propertyId: input.listingId,
    }).lean<UnitDocument | null>();
    if (!record) return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    await this.models.ListingAuditEvent.create({
      propertyId: input.listingId,
      actorId: input.ownerId,
      action: 'inventory_unit_deleted',
      version: record.version,
      reasonCodes: [],
    });
    return { ok: true as const };
  }

  async suppressStaleListings(input: Parameters<ListingRepository['suppressStaleListings']>[0]) {
    const records = await this.models.Property.find({
      status: 'live',
      'freshness.nextConfirmationDueAt': { $lte: input.dueBefore },
    })
      .sort({ 'freshness.nextConfirmationDueAt': 1, _id: 1 })
      .limit(input.limit)
      .lean<PropertyDocument[]>();
    const updated: StoredListing[] = [];
    for (const record of records) {
      const changed = await this.models.Property.findOneAndUpdate(
        { _id: record._id, status: 'live', version: record.version },
        {
          $set: {
            status: 'expired',
            'freshness.staleSuppressedAt': input.now,
            updatedAt: input.now,
          },
          $inc: { version: 1 },
        },
        { new: true, runValidators: true },
      ).lean<PropertyDocument | null>();
      if (!changed) continue;
      await this.models.ListingAuditEvent.create({
        propertyId: changed._id.toString(),
        actorId: 'system',
        action: 'stale_suppressed',
        fromStatus: 'live',
        toStatus: 'expired',
        version: changed.version,
        reasonCodes: ['availability_confirmation_due'],
        createdAt: input.now,
      });
      updated.push(toStoredListing(changed));
    }
    return updated;
  }

  async updateListingDraft(input: Parameters<ListingRepository['updateListingDraft']>[0]) {
    if (!Types.ObjectId.isValid(input.id)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }

    const record = await this.models.Property.findOneAndUpdate(
      {
        _id: input.id,
        ownerId: input.ownerId,
        status: 'draft',
        version: input.expectedVersion,
      },
      {
        $set: {
          category: input.category,
          draft: input.draft,
          location: locationIndexFields(input.draft),
        },
        $inc: { version: 1 },
      },
      { new: true, runValidators: true },
    ).lean<PropertyDocument | null>();

    if (!record) {
      const current = await this.models.Property.findById(input.id)
        .select({ ownerId: 1, status: 1, version: 1 })
        .lean<Pick<PropertyDocument, 'ownerId' | 'status' | 'version'> | null>();
      if (!current || current.ownerId !== input.ownerId) {
        return { ok: false as const, reason: 'not_found_or_forbidden' as const };
      }
      if (current.status !== 'draft') {
        return {
          ok: false as const,
          reason: 'invalid_state' as const,
          currentStatus: current.status,
        };
      }
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }

    await this.models.ListingAuditEvent.create({
      propertyId: input.id,
      actorId: record.ownerId,
      action: 'draft_autosaved',
      fromStatus: record.status,
      toStatus: record.status,
      version: record.version,
    });
    return { ok: true as const, listing: toStoredListing(record) };
  }

  async submitListingEdit(
    input: Parameters<ListingRepository['submitListingEdit']>[0],
  ): Promise<ListingEditPersistResult> {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return {
        ok: true as const,
        stored: {
          ok: false as const,
          status: 404,
          code: 'NOT_FOUND' as const,
          message: 'Listing was not found',
        },
      };
    }

    return this.withRetryableTransaction<ListingEditPersistResult>(async (session) => {
      const existing = await this.models.ListingEditIdempotency.findOne({
        key: input.idempotencyKey,
      })
        .session(session)
        .lean<ListingEditIdempotencyDocument | null>();
      if (existing) {
        if (
          existing.ownerId !== input.ownerId ||
          existing.listingId !== input.listingId ||
          existing.requestFingerprint !== input.requestFingerprint
        ) {
          return { ok: false as const, reason: 'idempotency_conflict' as const };
        }
        if (existing.status === 'stored' && existing.result) {
          return { ok: true as const, stored: existing.result };
        }
        return { ok: false as const, reason: 'in_progress' as const };
      }

      await this.models.ListingEditIdempotency.create(
        [
          {
            key: input.idempotencyKey,
            ownerId: input.ownerId,
            listingId: input.listingId,
            requestFingerprint: input.requestFingerprint,
            status: 'in_progress',
          },
        ],
        { session, ordered: true },
      );

      const current = await this.models.Property.findById(input.listingId)
        .session(session)
        .lean<PropertyDocument | null>();
      let stored: ListingEditStoredResult;
      if (!current || current.ownerId !== input.ownerId) {
        stored = {
          ok: false,
          status: 404,
          code: 'NOT_FOUND',
          message: 'Listing was not found',
        };
      } else if (current.status !== 'live') {
        stored = {
          ok: false,
          status: 409,
          code: 'STATE_CONFLICT',
          message: 'Only live listings can be edited through revision review',
          details: { currentStatus: current.status },
        };
      } else if (current.version !== input.expectedVersion) {
        stored = {
          ok: false,
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Listing has changed since this edit was loaded',
          details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
        };
      } else if (current.pendingRevision?.status === 'manual_review') {
        stored = {
          ok: false,
          status: 409,
          code: 'STATE_CONFLICT',
          message: 'A material edit is already pending review',
          details: { pendingRevisionId: current.pendingRevision.id },
        };
      } else if (
        input.expectedMediaOrderVersion !== undefined &&
        (await this.currentMediaOrderVersionInSession(input.listingId, input.ownerId, session)) !==
          input.expectedMediaOrderVersion
      ) {
        stored = {
          ok: false,
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Listing media changed since this edit was loaded',
          details: { receivedVersion: input.expectedMediaOrderVersion },
        };
      } else if (input.changedFields.length === 0) {
        const listing = toStoredListing(current);
        stored = {
          ok: true,
          status: 200,
          listing,
          data: editResult({
            listing,
            classification: 'harmless',
            changedFields: [],
            messages: ['No listing fields changed.'],
          }),
        };
      } else if (input.classification === 'harmless') {
        const updated = await this.models.Property.findOneAndUpdate(
          {
            _id: input.listingId,
            ownerId: input.ownerId,
            status: 'live',
            version: input.expectedVersion,
          },
          {
            $set: {
              category: input.category,
              draft: input.draft,
              location: locationIndexFields(input.draft),
            },
            $inc: { version: 1 },
          },
          { new: true, session, runValidators: true },
        ).lean<PropertyDocument | null>();
        if (!updated) {
          stored = {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            message: 'Listing has changed since this edit was loaded',
            details: { receivedVersion: input.expectedVersion },
          };
        } else {
          await this.models.ListingAuditEvent.create(
            [
              {
                propertyId: input.listingId,
                actorId: input.ownerId,
                action: 'edit_revision_applied',
                fromStatus: 'live',
                toStatus: 'live',
                version: updated.version,
                reasonCodes: [],
                correlationId: input.correlationId,
                safeMetadata: {
                  classification: 'harmless',
                  changedFields: auditChangedFields(input.changedFields),
                },
              },
            ],
            { session, ordered: true },
          );
          const listing = toStoredListing(updated);
          stored = {
            ok: true,
            status: 200,
            listing,
            data: editResult({
              listing,
              classification: 'harmless',
              changedFields: input.changedFields,
              messages: ['Availability changes were applied to the live listing.'],
            }),
          };
        }
      } else {
        const now = this.faults.editNow?.() ?? new Date();
        const revisionId = opaqueId();
        const readyMedia = await this.listReadyMediaForSubmission(
          input.listingId,
          input.ownerId,
          session,
        );
        const proposedListing = toStoredListing({
          ...current,
          category: input.category,
          draft: input.draft,
        });
        const priorAttempts = await this.recordSubmissionAttempt(input.ownerId, now, session);
        const listingForCheck = {
          ...toRequiredFieldSource(proposedListing, {
            publisherDeclarationAccepted: true,
            termsAccepted: true,
            guidedPhotoLabels: readyMedia
              .map((asset) => asset.guidedLabel)
              .filter(Boolean) as string[],
          }),
          id: input.listingId,
          ownerId: input.ownerId,
          version: current.version,
          status: current.status,
        };
        const mediaForCheck = readyMedia.map((asset) => ({
          id: asset.id,
          ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
          width: asset.width,
          height: asset.height,
          bytes: asset.bytes,
        }));
        const preliminaryCheck = await input.checkProvider.run({
          listing: listingForCheck,
          media: mediaForCheck,
          duplicateSignals: {
            exactFingerprintMatches: 0,
            recentSubmissionAttemptsLastHour: priorAttempts,
          },
        });
        const proposedFingerprint = fingerprintForListing(
          proposedListing,
          now,
          input.fingerprintPepper,
        );
        const duplicateSignals: ListingDuplicateSignals & {
          previousFingerprint?: ReturnType<typeof fingerprintForListing>;
        } =
          preliminaryCheck.decision === 'changes_required'
            ? { exactFingerprintMatches: 0, recentSubmissionAttemptsLastHour: priorAttempts }
            : await this.updateListingFingerprintForMaterialEdit(proposedFingerprint, session);
        const check =
          preliminaryCheck.decision === 'changes_required'
            ? preliminaryCheck
            : await input.checkProvider.run({
                listing: listingForCheck,
                media: mediaForCheck,
                duplicateSignals: {
                  exactFingerprintMatches: duplicateSignals.exactFingerprintMatches,
                  recentSubmissionAttemptsLastHour: priorAttempts,
                },
              });
        const [checkRun] = await this.models.AutomatedCheck.create(
          [
            {
              runId: opaqueId(),
              propertyId: input.listingId,
              triggeredBy: input.ownerId,
              trigger: 'edit',
              revisionId,
              result: check.decision,
              reasonCodes: check.reasonCodes,
              evidence: {
                missingFieldKeys: Array.isArray(check.evidence.missingFieldKeys)
                  ? check.evidence.missingFieldKeys
                  : [],
                guidedPhotoLabels: Array.isArray(check.evidence.guidedPhotoLabels)
                  ? check.evidence.guidedPhotoLabels
                  : [],
                exactFingerprintMatches:
                  typeof check.evidence.exactFingerprintMatches === 'number'
                    ? check.evidence.exactFingerprintMatches
                    : 0,
                recentSubmissionAttemptsLastHour:
                  typeof check.evidence.recentSubmissionAttemptsLastHour === 'number'
                    ? check.evidence.recentSubmissionAttemptsLastHour
                    : priorAttempts,
              },
              messages: check.messages,
              createdAt: now,
            },
          ],
          { session, ordered: true },
        );
        if (!checkRun) throw new Error('Automated edit check creation failed');
        const pendingRevision: StoredPendingListingRevision = {
          id: revisionId,
          status:
            check.decision === 'passed_publish'
              ? 'automated_check'
              : check.decision === 'manual_review'
                ? 'manual_review'
                : 'changes_required',
          draft: input.draft,
          category: input.category,
          baseVersion: current.version,
          revisionVersion: 1,
          changedFields: input.changedFields,
          automatedCheckRunId: checkRun._id.toString(),
          checkResult: check.decision,
          reasonCodes: check.reasonCodes,
          messages: check.messages,
          proposedFingerprint,
          ...(duplicateSignals.previousFingerprint
            ? { previousFingerprint: duplicateSignals.previousFingerprint }
            : {}),
          submittedAt: now,
          updatedAt: now,
        };
        const passed = check.decision === 'passed_publish';
        const update = passed
          ? {
              $set: {
                category: input.category,
                draft: input.draft,
                location: locationIndexFields(input.draft),
                latestAutomatedCheckRunId: checkRun._id.toString(),
              },
              $unset: { pendingRevision: 1 },
              $inc: { version: 1 },
            }
          : {
              $set: {
                pendingRevision,
                latestAutomatedCheckRunId: checkRun._id.toString(),
              },
              $inc: { version: 1 },
            };
        const updated = await this.models.Property.findOneAndUpdate(
          {
            _id: input.listingId,
            ownerId: input.ownerId,
            status: 'live',
            version: input.expectedVersion,
          },
          update,
          { new: true, session, runValidators: true },
        ).lean<PropertyDocument | null>();
        if (!updated) {
          stored = {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            message: 'Listing has changed since this edit was loaded',
            details: { receivedVersion: input.expectedVersion },
          };
        } else {
          await this.models.ListingAuditEvent.create(
            [
              {
                propertyId: input.listingId,
                actorId: input.ownerId,
                action: passed ? 'edit_revision_applied' : 'edit_revision_created',
                fromStatus: 'live',
                toStatus: passed ? 'live' : pendingRevision.status,
                version: updated.version,
                reasonCodes: check.reasonCodes,
                correlationId: input.correlationId,
                safeMetadata: {
                  revisionId,
                  classification: 'material',
                  changedFields: auditChangedFields(input.changedFields),
                  checkRunId: checkRun._id.toString(),
                },
              },
            ],
            { session, ordered: true },
          );
          const listing = toStoredListing(updated);
          stored = {
            ok: true,
            status: 200,
            listing,
            data: editResult({
              listing,
              classification: 'material',
              changedFields: input.changedFields,
              ...(passed ? {} : { pendingRevision }),
              checkRunId: checkRun._id.toString(),
              reasonCodes: check.reasonCodes,
              messages: passed
                ? ['Material edit passed automated checks and is now live.']
                : check.messages,
            }),
          };
        }
      }

      if (this.faults.failEditBeforeIdempotencyStore?.()) {
        throw new Error('Injected listing edit finalization fault');
      }
      await this.models.ListingEditIdempotency.updateOne(
        { key: input.idempotencyKey, ownerId: input.ownerId, listingId: input.listingId },
        { $set: { status: 'stored', result: stored } },
        { session },
      );
      return { ok: true as const, stored };
    });
  }

  async cancelPendingListingRevision(
    input: Parameters<ListingRepository['cancelPendingListingRevision']>[0],
  ) {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    return this.withRetryableTransaction(async (session) => {
      const current = await this.models.Property.findById(input.listingId)
        .session(session)
        .lean<PropertyDocument | null>();
      if (!current || current.ownerId !== input.ownerId) {
        return { ok: false as const, reason: 'not_found_or_forbidden' as const };
      }
      if (current.version !== input.expectedVersion) {
        return {
          ok: false as const,
          reason: 'version_conflict' as const,
          currentVersion: current.version,
        };
      }
      if (current.pendingRevision?.status !== 'manual_review') {
        return {
          ok: false as const,
          reason: 'invalid_state' as const,
          currentStatus: current.pendingRevision?.status ?? current.status,
        };
      }
      const record = await this.models.Property.findOneAndUpdate(
        {
          _id: input.listingId,
          ownerId: input.ownerId,
          version: input.expectedVersion,
          'pendingRevision.status': 'manual_review',
          'pendingRevision.id': current.pendingRevision.id,
        },
        { $unset: { pendingRevision: 1 }, $inc: { version: 1 } },
        { new: true, session, runValidators: true },
      ).lean<PropertyDocument | null>();
      if (!record) {
        return {
          ok: false as const,
          reason: 'version_conflict' as const,
          currentVersion: input.expectedVersion,
        };
      }
      await this.restorePreviousListingFingerprint(current.pendingRevision, session);
      await this.models.ListingAuditEvent.create(
        [
          {
            propertyId: input.listingId,
            actorId: input.ownerId,
            action: 'edit_revision_cancelled',
            fromStatus: 'manual_review',
            toStatus: 'live',
            version: record.version,
            reasonCodes: [],
            correlationId: input.correlationId,
          },
        ],
        { session, ordered: true },
      );
      return { ok: true as const, listing: toStoredListing(record) };
    });
  }

  async submitListing(input: Parameters<ListingRepository['submitListing']>[0]) {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return {
        ok: true as const,
        stored: {
          ok: false as const,
          status: 404,
          code: 'NOT_FOUND' as const,
          message: 'Listing was not found',
        },
      };
    }

    return this.withRetryableTransaction(async (session) => {
      const existing = await this.models.ListingSubmissionIdempotency.findOne({
        key: input.idempotencyKey,
      })
        .session(session)
        .lean<ListingSubmissionIdempotencyDocument | null>();
      if (existing) {
        if (
          existing.ownerId !== input.ownerId ||
          existing.listingId !== input.listingId ||
          existing.requestFingerprint !== input.requestFingerprint
        ) {
          return { ok: false as const, reason: 'idempotency_conflict' as const };
        }
        if (existing.status === 'stored' && existing.result) {
          return { ok: true as const, stored: existing.result };
        }
        return { ok: false as const, reason: 'in_progress' as const };
      }

      const current = await this.models.Property.findById(input.listingId)
        .session(session)
        .lean<PropertyDocument | null>();
      let stored: ListingSubmissionStoredResult;

      if (!current || current.ownerId !== input.ownerId) {
        stored = {
          ok: false,
          status: 404,
          code: 'NOT_FOUND',
          message: 'Listing was not found',
        };
      } else if (current.status !== 'draft') {
        stored = {
          ok: false,
          status: 409,
          code: 'STATE_CONFLICT',
          message: 'Only draft listings can be submitted',
          details: { currentStatus: current.status },
        };
      } else if (current.version !== input.expectedVersion) {
        stored = {
          ok: false,
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Listing draft has changed since this version was loaded',
          details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
        };
      } else {
        await this.models.ListingSubmissionIdempotency.create(
          [
            {
              key: input.idempotencyKey,
              ownerId: input.ownerId,
              listingId: input.listingId,
              requestFingerprint: input.requestFingerprint,
              status: 'in_progress',
            },
          ],
          { session, ordered: true },
        );

        const now = this.faults.submissionNow?.() ?? input.declaration.acceptedAt;
        const declarationInput = { ...input.declaration, acceptedAt: now };
        const priorAttempts = await this.recordSubmissionAttempt(input.ownerId, now, session);
        const readyMedia = await this.listReadyMediaForSubmission(
          input.listingId,
          input.ownerId,
          session,
        );
        const storedCurrent = toStoredListing(current);
        const listingForCheck = {
          ...toRequiredFieldSource(storedCurrent, {
            publisherDeclarationAccepted: true,
            termsAccepted: true,
            guidedPhotoLabels: readyMedia
              .map((asset) => asset.guidedLabel)
              .filter(Boolean) as string[],
          }),
          id: input.listingId,
          ownerId: input.ownerId,
          version: current.version,
          status: current.status,
        };
        const mediaForCheck = readyMedia.map((asset) => ({
          id: asset.id,
          ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
          width: asset.width,
          height: asset.height,
          bytes: asset.bytes,
        }));
        const preliminaryCheck = await input.checkProvider.run({
          listing: listingForCheck,
          media: mediaForCheck,
          duplicateSignals: {
            exactFingerprintMatches: 0,
            recentSubmissionAttemptsLastHour: priorAttempts,
          },
        });
        const duplicateSignals =
          preliminaryCheck.decision === 'changes_required'
            ? { exactFingerprintMatches: 0, recentSubmissionAttemptsLastHour: priorAttempts }
            : await this.reserveOrDetectDuplicateFingerprint(
                fingerprintForListing(storedCurrent, now, input.fingerprintPepper),
                session,
              );
        const check =
          preliminaryCheck.decision === 'changes_required'
            ? preliminaryCheck
            : await input.checkProvider.run({
                listing: listingForCheck,
                media: mediaForCheck,
                duplicateSignals: {
                  exactFingerprintMatches: duplicateSignals.exactFingerprintMatches,
                  recentSubmissionAttemptsLastHour: priorAttempts,
                },
              });
        const checkRunId = opaqueId();
        const finalStatus: Extract<ListingState, 'draft' | 'live' | 'manual_review'> =
          check.decision === 'passed_publish'
            ? 'live'
            : check.decision === 'manual_review'
              ? 'manual_review'
              : 'draft';
        const baseResult: ListingSubmissionResult = {
          listingId: input.listingId,
          status: finalStatus,
          version: finalStatus === 'draft' ? current.version : current.version + 1,
          manualReviewRequired: finalStatus === 'manual_review',
          reasonCodes: check.reasonCodes,
          messages: check.messages,
          checkRunId,
          submittedAt: now.toISOString(),
          updatedAt: now.toISOString(),
        };
        stored =
          finalStatus === 'draft'
            ? {
                ok: false,
                status: 400,
                code: 'VALIDATION_FAILED',
                message: 'Listing requires changes before submission',
                details: baseResult,
              }
            : { ok: true, status: 200, data: baseResult };

        const [declaration] = await this.models.PublisherDeclaration.create(
          [
            {
              ...declarationInput,
              propertyId: input.listingId,
              publisherRole: current.publisherRole,
              declaredNoBrokerage: storedCurrent.draft.zeroBrokerageClaimed === true,
            },
          ],
          { session, ordered: true },
        );
        if (!declaration) throw new Error('Publisher declaration creation failed');
        const [checkRun] = await this.models.AutomatedCheck.create(
          [
            {
              runId: checkRunId,
              propertyId: input.listingId,
              triggeredBy: input.ownerId,
              trigger: 'submit',
              result: check.decision,
              reasonCodes: check.reasonCodes,
              evidence: check.evidence,
              messages: check.messages,
              createdAt: now,
            },
          ],
          { session, ordered: true },
        );
        if (!checkRun) throw new Error('Automated check creation failed');

        await this.models.ListingAuditEvent.create(
          [
            {
              propertyId: input.listingId,
              actorId: input.ownerId,
              action: 'publisher_declaration_recorded',
              fromStatus: 'draft',
              toStatus: 'draft',
              version: current.version,
              reasonCodes: [],
              correlationId: input.correlationId,
            },
            {
              propertyId: input.listingId,
              actorId: input.ownerId,
              action: 'automated_check_completed',
              fromStatus: 'draft',
              toStatus: finalStatus === 'draft' ? 'draft' : 'automated_check',
              version: current.version,
              reasonCodes: check.reasonCodes,
              correlationId: input.correlationId,
            },
          ],
          { session, ordered: true },
        );

        if (finalStatus === 'draft') {
          await this.models.ListingAuditEvent.create(
            [
              {
                propertyId: input.listingId,
                actorId: input.ownerId,
                action: 'state_transition_rejected',
                fromStatus: 'draft',
                toStatus: 'draft',
                version: current.version,
                reasonCodes: check.reasonCodes,
                correlationId: input.correlationId,
              },
            ],
            { session, ordered: true },
          );
        } else {
          const updated = await this.models.Property.findOneAndUpdate(
            {
              _id: input.listingId,
              ownerId: input.ownerId,
              status: 'draft',
              version: input.expectedVersion,
            },
            {
              $set: {
                status: finalStatus,
                declarationId: declaration._id.toString(),
                latestAutomatedCheckRunId: checkRun._id.toString(),
                submittedAt: now,
                ...(finalStatus === 'live' ? { liveAt: now } : {}),
              },
              $inc: { version: 1 },
            },
            { new: true, session, runValidators: true },
          ).lean<PropertyDocument | null>();
          if (!updated) {
            stored = {
              ok: false,
              status: 409,
              code: 'VERSION_CONFLICT',
              message: 'Listing draft has changed since this version was loaded',
              details: { receivedVersion: input.expectedVersion },
            };
          } else {
            await this.models.ListingAuditEvent.create(
              [
                {
                  propertyId: input.listingId,
                  actorId: input.ownerId,
                  action: 'state_transitioned',
                  fromStatus: 'draft',
                  toStatus: 'automated_check',
                  version: current.version,
                  reasonCodes: check.reasonCodes,
                  correlationId: input.correlationId,
                },
                {
                  propertyId: input.listingId,
                  actorId: input.ownerId,
                  action: 'state_transitioned',
                  fromStatus: 'automated_check',
                  toStatus: updated.status,
                  version: updated.version,
                  reasonCodes: check.reasonCodes,
                  correlationId: input.correlationId,
                },
              ],
              { session, ordered: true },
            );
            if (stored.ok) {
              stored = {
                ...stored,
                data: {
                  ...stored.data,
                  status: updated.status,
                  version: updated.version,
                  updatedAt: updated.updatedAt.toISOString(),
                },
              };
            }
          }
        }
      }

      if (stored.ok || stored.code !== 'VALIDATION_FAILED') {
        const update = await this.models.ListingSubmissionIdempotency.updateOne(
          { key: input.idempotencyKey, ownerId: input.ownerId, listingId: input.listingId },
          { $set: { status: 'stored', result: stored } },
          { session },
        );
        if (update.matchedCount === 0) {
          await this.models.ListingSubmissionIdempotency.create(
            [
              {
                key: input.idempotencyKey,
                ownerId: input.ownerId,
                listingId: input.listingId,
                requestFingerprint: input.requestFingerprint,
                status: 'stored',
                result: stored,
              },
            ],
            { session, ordered: true },
          );
        }
      } else {
        await this.models.ListingSubmissionIdempotency.deleteOne(
          { key: input.idempotencyKey, ownerId: input.ownerId, listingId: input.listingId },
          { session },
        );
      }
      if (this.faults.failSubmitBeforeIdempotencyStore?.()) {
        throw new Error('Injected listing submission finalization fault');
      }
      return { ok: true as const, stored };
    });
  }

  async listReviewQueue(input: AdminListingReviewFilters) {
    const direction = input.order === 'oldest' ? 1 : -1;
    const cursor = input.cursor ? decodeReviewCursor(input.cursor) : undefined;
    const submittedAtCursor = cursor ? new Date(cursor.submittedAt) : undefined;
    if (cursor && !Types.ObjectId.isValid(cursor.id)) {
      throw new InvalidReviewCursorError();
    }
    const andFilters: Record<string, unknown>[] = [
      { $or: [{ status: 'manual_review' }, { 'pendingRevision.status': 'manual_review' }] },
    ];
    if (input.category) {
      andFilters.push({
        $or: [
          { status: 'manual_review', category: input.category },
          {
            status: 'live',
            'pendingRevision.status': 'manual_review',
            'pendingRevision.category': input.category,
          },
        ],
      });
    }
    const pipeline: PipelineStage[] = [
      { $match: andFilters.length === 1 ? andFilters[0]! : { $and: andFilters } },
      {
        $addFields: {
          effectiveReviewSubmittedAt: {
            $cond: [
              { $eq: ['$pendingRevision.status', 'manual_review'] },
              '$pendingRevision.submittedAt',
              { $ifNull: ['$submittedAt', '$updatedAt'] },
            ],
          },
          latestAutomatedCheckObjectId: {
            $convert: {
              input: '$latestAutomatedCheckRunId',
              to: 'objectId',
              onError: null,
              onNull: null,
            },
          },
        },
      },
    ];
    if (cursor && submittedAtCursor) {
      pipeline.push({
        $match: {
          $or:
            input.order === 'oldest'
              ? [
                  { effectiveReviewSubmittedAt: { $gt: submittedAtCursor } },
                  {
                    effectiveReviewSubmittedAt: submittedAtCursor,
                    _id: { $gt: new Types.ObjectId(cursor.id) },
                  },
                ]
              : [
                  { effectiveReviewSubmittedAt: { $lt: submittedAtCursor } },
                  {
                    effectiveReviewSubmittedAt: submittedAtCursor,
                    _id: { $lt: new Types.ObjectId(cursor.id) },
                  },
                ],
        },
      });
    }
    if (input.reasonCode) {
      pipeline.push(
        {
          $lookup: {
            from: 'automatedCheckRuns',
            localField: 'latestAutomatedCheckObjectId',
            foreignField: '_id',
            as: 'latestReasonCheck',
            pipeline: [{ $match: { reasonCodes: input.reasonCode } }],
          },
        },
        { $match: { latestReasonCheck: { $ne: [] } } },
      );
    }
    pipeline.push(
      { $sort: { effectiveReviewSubmittedAt: direction, _id: direction } },
      { $limit: input.limit + 1 },
      {
        $project: {
          effectiveReviewSubmittedAt: 0,
          latestAutomatedCheckObjectId: 0,
          latestReasonCheck: 0,
        },
      },
    );
    const records = await this.models.Property.aggregate<PropertyDocument>(pipeline);
    const limited = records.slice(0, input.limit);
    const hasMore = records.length > input.limit;
    const cursorRecord = limited.at(-1);
    return {
      results: await Promise.all(limited.map((record) => this.snapshotForRecord(record))),
      ...(hasMore && cursorRecord
        ? { nextCursor: encodeReviewCursor(toStoredListing(cursorRecord)) }
        : {}),
    };
  }

  async getReviewSnapshot(listingId: string) {
    if (!Types.ObjectId.isValid(listingId)) return null;
    const record = await this.models.Property.findById(listingId).lean<PropertyDocument | null>();
    return record ? this.snapshotForRecord(record) : null;
  }

  async decideListingReview(input: Parameters<ListingRepository['decideListingReview']>[0]) {
    if (!Types.ObjectId.isValid(input.listingId)) {
      return {
        ok: true as const,
        stored: {
          ok: false as const,
          status: 404,
          code: 'NOT_FOUND' as const,
          message: 'Listing was not found',
        },
      };
    }

    return this.withRetryableTransaction<ListingReviewDecisionPersistResult>(async (session) => {
      const existing = await this.models.ListingReviewDecisionIdempotency.findOne({
        key: input.idempotencyKey,
      })
        .session(session)
        .lean<ListingReviewDecisionIdempotencyDocument | null>();
      if (existing) {
        if (
          existing.actorId !== input.actorId ||
          existing.listingId !== input.listingId ||
          existing.requestFingerprint !== input.requestFingerprint
        ) {
          return { ok: false as const, reason: 'idempotency_conflict' as const };
        }
        if (existing.status === 'stored' && existing.result) {
          return { ok: true as const, stored: existing.result };
        }
        return { ok: false as const, reason: 'in_progress' as const };
      }

      await this.models.ListingReviewDecisionIdempotency.create(
        [
          {
            key: input.idempotencyKey,
            actorId: input.actorId,
            listingId: input.listingId,
            requestFingerprint: input.requestFingerprint,
            status: 'in_progress',
          },
        ],
        { session, ordered: true },
      );

      const current = await this.models.Property.findById(input.listingId)
        .session(session)
        .lean<PropertyDocument | null>();
      let stored: ListingReviewDecisionStoredResult;
      if (!current) {
        stored = {
          ok: false,
          status: 404,
          code: 'NOT_FOUND',
          message: 'Listing was not found',
        };
      } else if (
        current.status !== 'manual_review' &&
        current.pendingRevision?.status !== 'manual_review'
      ) {
        stored = {
          ok: false,
          status: 409,
          code: 'STATE_CONFLICT',
          message:
            'Only listings or revisions awaiting manual review can receive moderation decisions',
          details: { currentStatus: current.status },
        };
      } else if (current.version !== input.expectedVersion) {
        stored = {
          ok: false,
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Listing has changed since this review was loaded',
          details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
        };
      } else {
        const now = new Date();
        const toStatus = statusForDecision(input.decision);
        const isMaterialEditReview =
          current.status === 'live' && current.pendingRevision?.status === 'manual_review';
        const update = isMaterialEditReview
          ? input.decision === 'approve'
            ? {
                $set: {
                  category: current.pendingRevision!.category,
                  draft: current.pendingRevision!.draft,
                  location: locationIndexFields(current.pendingRevision!.draft),
                  status: 'live',
                  liveAt: current.liveAt ?? now,
                },
                $unset: { pendingRevision: 1 },
                $inc: { version: 1 },
              }
            : {
                $set: {
                  'pendingRevision.status':
                    toStatus === 'changes_required' ? 'changes_required' : 'rejected',
                  'pendingRevision.updatedAt': now,
                },
                $inc: { version: 1, 'pendingRevision.revisionVersion': 1 },
              }
          : {
              $set: {
                status: toStatus,
                ...(toStatus === 'live' ? { liveAt: now } : {}),
              },
              $inc: { version: 1 },
            };
        const updated = await this.models.Property.findOneAndUpdate(
          isMaterialEditReview
            ? {
                _id: input.listingId,
                status: 'live',
                'pendingRevision.status': 'manual_review',
                'pendingRevision.id': current.pendingRevision!.id,
                version: input.expectedVersion,
              }
            : {
                _id: input.listingId,
                status: 'manual_review',
                version: input.expectedVersion,
              },
          update,
          { new: true, session, runValidators: true },
        ).lean<PropertyDocument | null>();
        if (!updated) {
          stored = {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            message: 'Listing has changed since this review was loaded',
            details: { receivedVersion: input.expectedVersion },
          };
        } else {
          if (isMaterialEditReview) {
            if (input.decision === 'approve') {
              await this.applyApprovedListingFingerprint(current.pendingRevision!, session);
            } else {
              await this.restorePreviousListingFingerprint(current.pendingRevision!, session);
            }
          }
          const [decisionRecord] = await this.models.ReviewDecision.create(
            [
              {
                targetType: 'property',
                targetId: input.listingId,
                reviewerId: input.actorId,
                decision: input.decision,
                standardizedReason: input.reasonCode,
                ...(input.note ? { notes: input.note } : {}),
                fromStatus: isMaterialEditReview ? 'manual_review' : current.status,
                toStatus,
                listingVersion: updated.version,
                correlationId: input.correlationId,
                createdAt: now,
              },
            ],
            { session, ordered: true },
          );
          if (!decisionRecord) throw new Error('Review decision creation failed');
          const decision = toStoredReviewDecision(decisionRecord.toObject());
          await this.models.ListingAuditEvent.create(
            [
              {
                propertyId: input.listingId,
                actorId: input.actorId,
                action:
                  isMaterialEditReview && input.decision === 'approve'
                    ? 'edit_revision_applied'
                    : 'moderation_decision_applied',
                fromStatus: isMaterialEditReview ? 'manual_review' : current.status,
                toStatus,
                version: updated.version,
                reasonCodes: [input.reasonCode],
                correlationId: input.correlationId,
                safeMetadata: {
                  decisionId: decision.id,
                  decision: input.decision,
                  notePresent: Boolean(input.note),
                  ...(isMaterialEditReview ? { revisionId: current.pendingRevision!.id } : {}),
                },
                createdAt: now,
              },
            ],
            { session, ordered: true },
          );
          stored = {
            ok: true,
            status: 200,
            decision,
            listing: toStoredListing(updated),
          };
        }
      }

      if (this.faults.failReviewDecisionBeforeIdempotencyStore?.()) {
        throw new Error('Injected listing review decision finalization fault');
      }
      await this.models.ListingReviewDecisionIdempotency.updateOne(
        { key: input.idempotencyKey, actorId: input.actorId, listingId: input.listingId },
        { $set: { status: 'stored', result: stored } },
        { session },
      );
      return { ok: true as const, stored };
    });
  }

  private async snapshotForRecord(record: PropertyDocument): Promise<ListingReviewSnapshot> {
    const [declaration, latestCheck, decisions, auditEvents] = await Promise.all([
      record.declarationId && Types.ObjectId.isValid(record.declarationId)
        ? this.models.PublisherDeclaration.findById(
            record.declarationId,
          ).lean<PublisherDeclarationDocument | null>()
        : Promise.resolve(null),
      record.latestAutomatedCheckRunId && Types.ObjectId.isValid(record.latestAutomatedCheckRunId)
        ? this.models.AutomatedCheck.findById(
            record.latestAutomatedCheckRunId,
          ).lean<AutomatedCheckDocument | null>()
        : Promise.resolve(null),
      this.models.ReviewDecision.find({ targetType: 'property', targetId: record._id.toString() })
        .sort({ createdAt: -1 })
        .lean<ReviewDecisionDocument[]>(),
      this.models.ListingAuditEvent.find({ propertyId: record._id.toString() })
        .sort({ createdAt: -1 })
        .lean<ListingAuditEventDocument[]>(),
    ]);
    return {
      listing: toStoredListing(record),
      ...(declaration ? { declaration: toStoredPublisherDeclaration(declaration) } : {}),
      ...(latestCheck ? { latestCheck: toStoredAutomatedCheck(latestCheck) } : {}),
      decisions: decisions.map(toStoredReviewDecision),
      auditEvents: auditEvents.map(toStoredAuditEvent),
    };
  }

  private async listReadyMediaForSubmission(
    listingId: string,
    ownerId: string,
    session: mongoose.ClientSession,
  ) {
    const records = await this.mediaModels.MediaAsset.find({
      listingId,
      ownerId,
      status: 'ready',
    })
      .sort({ sortOrder: 1, createdAt: 1 })
      .session(session)
      .lean<Parameters<typeof toStoredMediaAsset>[0][]>();
    return records.map(toStoredMediaAsset);
  }

  private async currentMediaOrderVersionInSession(
    listingId: string,
    ownerId: string,
    session: mongoose.ClientSession,
  ) {
    const state = await this.mediaModels.MediaListingState.findOne({ listingId, ownerId })
      .session(session)
      .lean<{ orderVersion: number } | null>();
    if (state) return state.orderVersion;
    const latest = await this.mediaModels.MediaAsset.findOne({ listingId, ownerId })
      .sort({ orderVersion: -1 })
      .session(session)
      .lean<{ orderVersion: number } | null>();
    return latest?.orderVersion ?? 1;
  }

  private async recordSubmissionAttempt(
    ownerId: string,
    now: Date,
    session: mongoose.ClientSession,
  ) {
    const windowStart = new Date(now.getTime() - 60 * 60 * 1000);
    await this.models.ListingSubmissionAttemptLedger.updateOne(
      { ownerId },
      {
        $pull: { attempts: { $lt: windowStart } },
        $setOnInsert: { ownerId },
      },
      { upsert: true, session },
    );
    const ledger = await this.models.ListingSubmissionAttemptLedger.findOneAndUpdate(
      { ownerId },
      { $push: { attempts: now } },
      { new: true, upsert: true, session },
    ).lean<Pick<ListingSubmissionAttemptLedgerDocument, 'attempts'> | null>();
    return Math.max((ledger?.attempts.length ?? 1) - 1, 0);
  }

  private async reserveOrDetectDuplicateFingerprint(
    fingerprint: ReturnType<typeof fingerprintForListing>,
    session: mongoose.ClientSession,
  ): Promise<ListingDuplicateSignals> {
    const existingForListing = await this.models.ListingFingerprintGuard.findOne({
      listingId: fingerprint.listingId,
    })
      .session(session)
      .lean<ListingFingerprintGuardDocument | null>();
    if (existingForListing) {
      return { exactFingerprintMatches: 0, recentSubmissionAttemptsLastHour: 0 };
    }
    const existingDuplicate = await this.models.ListingFingerprintGuard.exists({
      listingId: { $ne: fingerprint.listingId },
      normalizedAddressHash: fingerprint.normalizedAddressHash,
      contentFingerprintHash: fingerprint.contentFingerprintHash,
      unitFingerprintHash: fingerprint.unitFingerprintHash,
    }).session(session);
    if (existingDuplicate) {
      return { exactFingerprintMatches: 1, recentSubmissionAttemptsLastHour: 0 };
    }

    await this.models.ListingFingerprintGuard.create(
      [
        {
          listingId: fingerprint.listingId,
          ownerId: fingerprint.ownerId,
          category: fingerprint.category,
          normalizedAddressHash: fingerprint.normalizedAddressHash,
          contentFingerprintHash: fingerprint.contentFingerprintHash,
          unitFingerprintHash: fingerprint.unitFingerprintHash,
        },
      ],
      { session, ordered: true },
    );
    return { exactFingerprintMatches: 0, recentSubmissionAttemptsLastHour: 0 };
  }

  private async updateListingFingerprintForMaterialEdit(
    fingerprint: ReturnType<typeof fingerprintForListing>,
    session: mongoose.ClientSession,
  ): Promise<
    ListingDuplicateSignals & { previousFingerprint?: ReturnType<typeof fingerprintForListing> }
  > {
    const previousFingerprint = await this.models.ListingFingerprintGuard.findOne({
      listingId: fingerprint.listingId,
    })
      .session(session)
      .lean<ListingFingerprintGuardDocument | null>();
    const existingDuplicate = await this.models.ListingFingerprintGuard.exists({
      listingId: { $ne: fingerprint.listingId },
      normalizedAddressHash: fingerprint.normalizedAddressHash,
      contentFingerprintHash: fingerprint.contentFingerprintHash,
      unitFingerprintHash: fingerprint.unitFingerprintHash,
    }).session(session);
    if (existingDuplicate) {
      return { exactFingerprintMatches: 1, recentSubmissionAttemptsLastHour: 0 };
    }

    await this.models.ListingFingerprintGuard.updateOne(
      { listingId: fingerprint.listingId },
      {
        $set: {
          ownerId: fingerprint.ownerId,
          category: fingerprint.category,
          normalizedAddressHash: fingerprint.normalizedAddressHash,
          contentFingerprintHash: fingerprint.contentFingerprintHash,
          unitFingerprintHash: fingerprint.unitFingerprintHash,
        },
        $setOnInsert: { listingId: fingerprint.listingId },
      },
      { upsert: true, session },
    );
    return {
      exactFingerprintMatches: 0,
      recentSubmissionAttemptsLastHour: 0,
      ...(previousFingerprint
        ? {
            previousFingerprint: {
              listingId: previousFingerprint.listingId,
              ownerId: previousFingerprint.ownerId,
              category: previousFingerprint.category,
              normalizedAddressHash: previousFingerprint.normalizedAddressHash,
              contentFingerprintHash: previousFingerprint.contentFingerprintHash,
              unitFingerprintHash: previousFingerprint.unitFingerprintHash,
              createdAt: previousFingerprint.createdAt,
            },
          }
        : {}),
    };
  }

  private async restorePreviousListingFingerprint(
    revision: Pick<PendingListingRevisionDocument, 'previousFingerprint'>,
    session: mongoose.ClientSession,
  ) {
    if (!revision.previousFingerprint) return;
    await this.models.ListingFingerprintGuard.updateOne(
      { listingId: revision.previousFingerprint.listingId },
      {
        $set: {
          ownerId: revision.previousFingerprint.ownerId,
          category: revision.previousFingerprint.category,
          normalizedAddressHash: revision.previousFingerprint.normalizedAddressHash,
          contentFingerprintHash: revision.previousFingerprint.contentFingerprintHash,
          unitFingerprintHash: revision.previousFingerprint.unitFingerprintHash,
        },
        $setOnInsert: { listingId: revision.previousFingerprint.listingId },
      },
      { upsert: true, session },
    );
  }

  private async applyApprovedListingFingerprint(
    revision: Pick<PendingListingRevisionDocument, 'proposedFingerprint'>,
    session: mongoose.ClientSession,
  ) {
    if (!revision.proposedFingerprint) return;
    const duplicate = await this.models.ListingFingerprintGuard.exists({
      listingId: { $ne: revision.proposedFingerprint.listingId },
      normalizedAddressHash: revision.proposedFingerprint.normalizedAddressHash,
      contentFingerprintHash: revision.proposedFingerprint.contentFingerprintHash,
      unitFingerprintHash: revision.proposedFingerprint.unitFingerprintHash,
    }).session(session);
    if (duplicate) {
      await this.models.ListingFingerprintGuard.deleteOne(
        { listingId: revision.proposedFingerprint.listingId },
        { session },
      );
      return;
    }
    await this.models.ListingFingerprintGuard.updateOne(
      { listingId: revision.proposedFingerprint.listingId },
      {
        $set: {
          ownerId: revision.proposedFingerprint.ownerId,
          category: revision.proposedFingerprint.category,
          normalizedAddressHash: revision.proposedFingerprint.normalizedAddressHash,
          contentFingerprintHash: revision.proposedFingerprint.contentFingerprintHash,
          unitFingerprintHash: revision.proposedFingerprint.unitFingerprintHash,
        },
        $setOnInsert: { listingId: revision.proposedFingerprint.listingId },
      },
      { upsert: true, session },
    );
  }

  private async withRetryableTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        let result: T | undefined;
        await session.withTransaction(async () => {
          result = await work(session);
        });
        return result as T;
      } catch (error) {
        if (isRetryableMongoError(error) && attempt < 4) continue;
        throw error;
      } finally {
        await session.endSession();
      }
    }
    throw new Error('MongoDB transaction retry limit exceeded');
  }
}

export const toStoredListing = (record: PropertyDocument): StoredListing => ({
  id: record._id.toString(),
  ownerId: record.ownerId,
  category: record.category,
  publisherRole: record.publisherRole,
  status: record.status,
  draft: record.draft ?? {},
  version: record.version,
  ...(record.createIdempotencyKey ? { createIdempotencyKey: record.createIdempotencyKey } : {}),
  ...(record.declarationId ? { declarationId: record.declarationId } : {}),
  ...(record.latestAutomatedCheckRunId
    ? { latestAutomatedCheckRunId: record.latestAutomatedCheckRunId }
    : {}),
  ...(record.pendingRevision
    ? { pendingRevision: toStoredPendingRevision(record.pendingRevision) }
    : {}),
  ...(record.submittedAt ? { submittedAt: record.submittedAt } : {}),
  ...(record.liveAt ? { liveAt: record.liveAt } : {}),
  ...(record.freshness
    ? {
        freshness: {
          ...(record.freshness.lastConfirmedAt
            ? { lastConfirmedAt: record.freshness.lastConfirmedAt }
            : {}),
          ...(record.freshness.nextConfirmationDueAt
            ? { nextConfirmationDueAt: record.freshness.nextConfirmationDueAt }
            : {}),
          ...(record.freshness.staleSuppressedAt
            ? { staleSuppressedAt: record.freshness.staleSuppressedAt }
            : {}),
        },
      }
    : {}),
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const toStoredInventoryUnit = (record: UnitDocument): StoredInventoryUnit => ({
  id: record._id.toString(),
  listingId: record.propertyId,
  ownerId: record.ownerId,
  status: record.status,
  ...(record.roomType ? { roomType: record.roomType } : {}),
  ...(record.occupancy !== undefined ? { occupancy: record.occupancy } : {}),
  ...(record.totalBeds !== undefined ? { totalBeds: record.totalBeds } : {}),
  ...(record.availableBeds !== undefined ? { availableBeds: record.availableBeds } : {}),
  ...(record.rentOverrideRupees !== undefined
    ? { rentOverrideRupees: record.rentOverrideRupees }
    : {}),
  ...(record.availabilityDate ? { availabilityDate: record.availabilityDate } : {}),
  ...(record.genderPolicy ? { genderPolicy: record.genderPolicy } : {}),
  version: record.version,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const toStoredPendingRevision = (
  record: PendingListingRevisionDocument,
): StoredPendingListingRevision => ({
  id: record.id,
  status: record.status,
  draft: record.draft,
  category: record.category,
  baseVersion: record.baseVersion,
  revisionVersion: record.revisionVersion,
  changedFields: record.changedFields,
  ...(record.automatedCheckRunId ? { automatedCheckRunId: record.automatedCheckRunId } : {}),
  ...(record.checkResult ? { checkResult: record.checkResult } : {}),
  reasonCodes: record.reasonCodes as AutomatedListingCheckReasonCode[],
  messages: record.messages,
  ...(record.proposedFingerprint ? { proposedFingerprint: record.proposedFingerprint } : {}),
  ...(record.previousFingerprint ? { previousFingerprint: record.previousFingerprint } : {}),
  submittedAt: record.submittedAt,
  updatedAt: record.updatedAt,
  ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
});

const toStoredPublisherDeclaration = (
  record: PublisherDeclarationDocument,
): StoredPublisherDeclaration => ({
  id: record._id.toString(),
  userId: record.userId,
  propertyId: record.propertyId,
  publisherRole: record.publisherRole,
  declarationTextVersion: record.declarationTextVersion,
  declarationTextHash: record.declarationTextHash,
  declaredAge18: record.declaredAge18,
  declaredNoBrokerage: record.declaredNoBrokerage,
  termsVersion: record.termsVersion,
  acceptedAt: record.acceptedAt,
});

const toStoredAutomatedCheck = (record: AutomatedCheckDocument): StoredAutomatedCheckRun => ({
  id: record._id.toString(),
  runId: record.runId,
  propertyId: record.propertyId,
  triggeredBy: record.triggeredBy,
  trigger: record.trigger === 'edit' ? 'edit' : 'submit',
  ...(record.revisionId ? { revisionId: record.revisionId } : {}),
  result: record.result as StoredAutomatedCheckRun['result'],
  reasonCodes: record.reasonCodes as AutomatedListingCheckReasonCode[],
  messages: record.messages,
  createdAt: record.createdAt,
});

const toStoredReviewDecision = (record: ReviewDecisionDocument): StoredReviewDecision => ({
  id: record._id.toString(),
  targetId: record.targetId,
  reviewerId: record.reviewerId,
  decision: normalizeReviewDecision(record.decision),
  fromStatus: record.fromStatus ?? 'manual_review',
  toStatus: record.toStatus ?? statusForDecision(normalizeReviewDecision(record.decision)),
  reasonCode: record.standardizedReason as AdminListingReviewReasonCode,
  ...(record.notes ? { note: record.notes } : {}),
  listingVersion: record.listingVersion ?? 1,
  ...(record.correlationId ? { correlationId: record.correlationId } : {}),
  createdAt: record.createdAt,
});

const toStoredAuditEvent = (record: ListingAuditEventDocument): StoredListingAuditEvent => ({
  id: record._id.toString(),
  propertyId: record.propertyId,
  actorId: record.actorId,
  action: record.action,
  ...(record.fromStatus ? { fromStatus: record.fromStatus } : {}),
  ...(record.toStatus ? { toStatus: record.toStatus } : {}),
  version: record.version,
  reasonCodes: record.reasonCodes,
  ...(record.correlationId ? { correlationId: record.correlationId } : {}),
  createdAt: record.createdAt,
});

const normalizeReviewDecision = (decision: ReviewDecisionDocument['decision']) => {
  if (decision === 'approved') return 'approve';
  if (decision === 'changes_required') return 'request_changes';
  if (decision === 'rejected') return 'reject';
  return decision as AdminListingReviewDecision;
};

const statusForDecision = (decision: AdminListingReviewDecision): ListingState => {
  if (decision === 'approve') return 'live';
  if (decision === 'request_changes') return 'changes_required';
  return 'rejected';
};

const allowedOwnerOperationStatuses = {
  pause: ['live'],
  renew: ['live', 'expired'],
  mark_rented: ['live', 'paused', 'expired'],
  republish: ['paused', 'occupied', 'expired'],
} as const satisfies Record<string, readonly ListingState[]>;

const statusForOwnerOperation = (
  operation: Parameters<ListingRepository['updateListingOperationalState']>[0]['operation'],
): ListingState => {
  if (operation === 'pause') return 'paused';
  if (operation === 'mark_rented') return 'occupied';
  return 'live';
};

const editResult = (input: {
  listing: StoredListing;
  classification: ListingEditSubmitResult['classification'];
  changedFields: ListingEditSubmitResult['changedFields'];
  pendingRevision?: StoredPendingListingRevision;
  checkRunId?: string;
  reasonCodes?: ListingEditSubmitResult['reasonCodes'];
  messages: string[];
}): ListingEditSubmitResult => ({
  listingId: input.listing.id,
  classification: input.classification,
  status: input.listing.status,
  version: input.listing.version,
  manualReviewRequired: input.pendingRevision?.status === 'manual_review',
  changedFields: input.changedFields,
  ...(input.pendingRevision
    ? {
        pendingRevision: {
          id: input.pendingRevision.id,
          status: input.pendingRevision.status,
          baseVersion: input.pendingRevision.baseVersion,
          revisionVersion: input.pendingRevision.revisionVersion,
          changedFields: input.pendingRevision.changedFields,
          manualReviewRequired: input.pendingRevision.status === 'manual_review',
          reasonCodes: input.pendingRevision.reasonCodes,
          messages: input.pendingRevision.messages,
          submittedAt: input.pendingRevision.submittedAt.toISOString(),
          updatedAt: input.pendingRevision.updatedAt.toISOString(),
        },
      }
    : {}),
  reasonCodes: input.reasonCodes ?? [],
  messages: input.messages,
  ...(input.checkRunId ? { checkRunId: input.checkRunId } : {}),
  updatedAt: input.listing.updatedAt.toISOString(),
});

const auditChangedFields = (fields: ListingEditSubmitResult['changedFields']) =>
  fields.slice(0, 80).map((field) => ({
    path: field.path,
    classification: field.classification,
  }));

const encodeReviewCursor = (listing: StoredListing) =>
  Buffer.from(
    JSON.stringify({
      submittedAt: reviewSubmittedAt(listing).toISOString(),
      id: listing.id,
    }),
    'utf8',
  ).toString('base64url');

const decodeReviewCursor = (cursor: string): { submittedAt: string; id: string } => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      submittedAt?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed.submittedAt === 'string' &&
      Number.isFinite(Date.parse(parsed.submittedAt)) &&
      typeof parsed.id === 'string' &&
      /^[A-Za-z0-9._:-]+$/.test(parsed.id)
    ) {
      return { submittedAt: parsed.submittedAt, id: parsed.id };
    }
  } catch {
    throw new InvalidReviewCursorError();
  }
  throw new InvalidReviewCursorError();
};

const encodePublicCursor = (input: {
  id: string;
  sort: PublicListingQuery['sort'];
  updatedAt: Date;
  score: number;
}) =>
  Buffer.from(
    JSON.stringify({
      v: 1,
      id: input.id,
      sort: input.sort,
      updatedAt: input.updatedAt.toISOString(),
      score: input.score,
    }),
    'utf8',
  ).toString('base64url');

const decodePublicCursor = (
  cursor: string,
): { id: string; sort: PublicListingQuery['sort']; updatedAt: Date; score: number } => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      id?: unknown;
      sort?: unknown;
      updatedAt?: unknown;
      score?: unknown;
    };
    if (
      parsed.v === 1 &&
      typeof parsed.id === 'string' &&
      Types.ObjectId.isValid(parsed.id) &&
      (parsed.sort === 'newest' || parsed.sort === 'oldest' || parsed.sort === 'relevance') &&
      typeof parsed.updatedAt === 'string' &&
      Number.isFinite(Date.parse(parsed.updatedAt)) &&
      typeof parsed.score === 'number'
    ) {
      return {
        id: parsed.id,
        sort: parsed.sort,
        updatedAt: new Date(parsed.updatedAt),
        score: parsed.score,
      };
    }
  } catch {
    throw new InvalidPublicListingCursorError();
  }
  throw new InvalidPublicListingCursorError();
};

const publicMongoFilter = (
  input: Partial<PublicListingQuery & PublicMapQuery>,
): FilterQuery<PropertyDocument> => {
  const filter: FilterQuery<PropertyDocument> = { status: 'live' };
  if (input.city) filter['location.city'] = input.city;
  if (input.locality) filter['location.locality'] = input.locality;
  if (input.state) filter['location.state'] = input.state;
  if (input.category) filter.category = input.category;
  if (input.minRent !== undefined || input.maxRent !== undefined) {
    filter['draft.cost.baseRentRupees'] = {
      ...(input.minRent !== undefined ? { $gte: input.minRent } : {}),
      ...(input.maxRent !== undefined ? { $lte: input.maxRent } : {}),
    };
  }
  if (input.amenities?.length) filter['draft.amenities'] = { $all: input.amenities };
  if (input.furnishing) filter['draft.details.furnishing'] = input.furnishing;
  if (input.tenantPreference?.length) {
    filter['draft.policies.tenantPreference'] = { $in: input.tenantPreference };
  }
  if (input.availableOnOrBefore) {
    filter['draft.details.availabilityDate'] = { $lte: input.availableOnOrBefore };
  }
  if (input.bhk !== undefined) filter['draft.details.bhk'] = input.bhk;
  if (input.minAvailableBeds !== undefined) {
    filter['draft.details.availableBeds'] = { $gte: input.minAvailableBeds };
  }
  if (input.roomAvailable !== undefined) {
    filter['draft.details.roomAvailable'] = input.roomAvailable;
  }
  if (input.bedAvailable !== undefined) {
    filter['draft.details.bedAvailable'] = input.bedAvailable;
  }
  if (input.unitAvailable !== undefined) {
    filter['draft.details.unitAvailable'] = input.unitAvailable;
  }
  if (input.publisherType) {
    filter.publisherRole = input.publisherType === 'pg_manager' ? 'pg_manager' : 'property_owner';
  }
  if (input.zeroBrokerageOnly) filter['draft.zeroBrokerageClaimed'] = true;
  return filter;
};

const publicSort = (sort: PublicListingQuery['sort']) =>
  sort === 'oldest' ? ({ updatedAt: 1, _id: 1 } as const) : ({ updatedAt: -1, _id: -1 } as const);

const publicCursorFilter = (
  cursor: ReturnType<typeof decodePublicCursor>,
  sort: PublicListingQuery['sort'],
): FilterQuery<PropertyDocument> => {
  const id = new Types.ObjectId(cursor.id);
  return sort === 'oldest'
    ? {
        $or: [
          { updatedAt: { $gt: cursor.updatedAt } },
          { updatedAt: cursor.updatedAt, _id: { $gt: id } },
        ],
      }
    : {
        $or: [
          { updatedAt: { $lt: cursor.updatedAt } },
          { updatedAt: cursor.updatedAt, _id: { $lt: id } },
        ],
      };
};

const relevanceCursorMatch = (
  cursor: ReturnType<typeof decodePublicCursor>,
): PipelineStage.Match['$match'] => ({
  $or: [
    { searchScore: { $lt: cursor.score } },
    { searchScore: cursor.score, updatedAt: { $lt: cursor.updatedAt } },
    {
      searchScore: cursor.score,
      updatedAt: cursor.updatedAt,
      _id: { $lt: new Types.ObjectId(cursor.id) },
    },
  ],
});

const mapBoundingFilter = (input: PublicMapQuery): FilterQuery<PropertyDocument> => {
  if (
    input.north === undefined ||
    input.south === undefined ||
    input.east === undefined ||
    input.west === undefined
  ) {
    return {};
  }
  const box = (west: number, east: number) => ({
    'location.approximatePoint': {
      $geoWithin: {
        $box: [
          [west, input.south],
          [east, input.north],
        ],
      },
    },
  });
  if (input.west <= input.east) return box(input.west, input.east);
  return { $or: [box(input.west, 180), box(-180, input.east)] };
};

const nearMapPipeline = (
  input: PublicMapQuery,
  query: FilterQuery<PropertyDocument>,
): PipelineStage[] => {
  if (
    input.latitude === undefined ||
    input.longitude === undefined ||
    input.radiusKm === undefined
  ) {
    return [];
  }
  return [
    {
      $geoNear: {
        near: {
          type: 'Point',
          coordinates: [input.longitude, input.latitude],
        },
        distanceField: 'distanceMeters',
        spherical: true,
        maxDistance: (input.radiusKm ?? 0) * 1000,
        key: 'location.approximatePoint',
        query,
      },
    },
  ];
};

const reviewSubmittedAt = (listing: StoredListing) =>
  listing.pendingRevision?.status === 'manual_review'
    ? listing.pendingRevision.submittedAt
    : (listing.submittedAt ?? listing.updatedAt);

const locationIndexFields = (draft: ListingDraftData): PropertyDocument['location'] => {
  const coordinates = draft.location?.approximateGeo
    ? ([draft.location.approximateGeo.longitude, draft.location.approximateGeo.latitude] as [
        number,
        number,
      ])
    : undefined;
  return {
    ...(coordinates ? { approximatePoint: { type: 'Point', coordinates } } : {}),
    ...(draft.location?.address?.city ? { city: draft.location.address.city } : {}),
    ...(draft.location?.address?.locality ? { locality: draft.location.address.locality } : {}),
    ...(draft.location?.address?.state ? { state: draft.location.address.state } : {}),
  };
};

const definedOnly = <T extends Record<string, unknown>>(input: T) =>
  Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));

const toRequiredFieldSource = (
  listing: StoredListing,
  overrides: Partial<ListingRequiredFieldSource> = {},
): ListingRequiredFieldSource => {
  const draft = listing.draft ?? {};
  const source: ListingRequiredFieldSource = {
    category: listing.category,
    publisherRole: listing.publisherRole,
    ...overrides,
  };
  if (draft.title !== undefined) source.title = draft.title;
  if (draft.location !== undefined) source.location = draft.location;
  if (draft.cost !== undefined) source.cost = draft.cost;
  if (draft.details !== undefined) source.details = draft.details;
  if (draft.policies !== undefined) source.policies = draft.policies;
  if (draft.amenities !== undefined) source.amenities = draft.amenities;
  if (draft.zeroBrokerageClaimed !== undefined) {
    source.zeroBrokerageClaimed = draft.zeroBrokerageClaimed;
  }
  return source;
};

const isDuplicateKeyError = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;

const isRetryableMongoError = (error: unknown) =>
  isDuplicateKeyError(error) ||
  hasMongoErrorLabel(error, 'TransientTransactionError') ||
  hasMongoErrorLabel(error, 'UnknownTransactionCommitResult');

const hasMongoErrorLabel = (error: unknown, label: string) =>
  typeof error === 'object' &&
  error !== null &&
  'hasErrorLabel' in error &&
  typeof error.hasErrorLabel === 'function' &&
  error.hasErrorLabel(label);
