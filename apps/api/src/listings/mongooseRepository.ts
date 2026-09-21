import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import {
  type AdminListingReviewDecision,
  type AdminListingReviewFilters,
  type AdminListingReviewReasonCode,
  listingCategories,
  listingStates,
  type AutomatedListingCheckReasonCode,
  type ListingRequiredFieldSource,
  type ListingSubmissionResult,
  type ListingCategory,
  type ListingState,
  type PublisherRole,
} from '@rental/contracts';
import { opaqueId } from '../auth/hash.js';
import { getMediaModels, toStoredMediaAsset } from '../media/mongooseRepository.js';
import { fingerprintForListing } from './fingerprints.js';
import { InvalidReviewCursorError } from './repository.js';
import type {
  ListingDraftData,
  ListingRepository,
  ListingDuplicateSignals,
  ListingReviewDecisionPersistResult,
  ListingReviewDecisionStoredResult,
  ListingReviewSnapshot,
  StoredAutomatedCheckRun,
  StoredListingAuditEvent,
  StoredPublisherDeclaration,
  StoredReviewDecision,
  ListingSubmissionStoredResult,
  StoredListing,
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
  submittedAt?: Date;
  liveAt?: Date;
  location?: {
    approximatePoint?: { type: 'Point'; coordinates: [number, number] };
    city?: string;
    locality?: string;
  };
  createdAt: Date;
  updatedAt: Date;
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
  version: number;
  availabilityDate?: Date;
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
    | 'moderation_decision_applied';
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
] as const;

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
    submittedAt: Date,
    liveAt: Date,
    location: {
      approximatePoint: pointSchema,
      city: String,
      locality: String,
    },
  },
  { timestamps: true, collection: 'properties' },
);
propertySchema.index({ ownerId: 1, status: 1, updatedAt: -1 });
propertySchema.index({ status: 1, category: 1, updatedAt: -1 });
propertySchema.index({ status: 1, category: 1, submittedAt: 1, _id: 1 });
propertySchema.index({ status: 1, category: 1, submittedAt: -1, _id: -1 });
propertySchema.index({ status: 1, 'location.city': 1, category: 1 });
propertySchema.index({ 'location.approximatePoint': '2dsphere' });
propertySchema.index({ ownerId: 1, createIdempotencyKey: 1 }, { unique: true, sparse: true });
propertySchema.index({ _id: 1, ownerId: 1, version: 1 });
propertySchema.index({ latestAutomatedCheckRunId: 1 }, { sparse: true });

const unitSchema = new Schema<UnitDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    status: { type: String, enum: unitStatuses, required: true, index: true },
    roomType: String,
    occupancy: Number,
    totalBeds: Number,
    availableBeds: Number,
    version: { type: Number, required: true, min: 1 },
    availabilityDate: Date,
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
    result: { type: String, enum: automatedCheckResults, required: true, index: true },
    reasonCodes: { type: [String], default: [] },
    evidence: { type: Schema.Types.Mixed, required: true, default: {} },
    messages: { type: [String], default: [] },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'automatedCheckRuns' },
);
automatedCheckSchema.index({ propertyId: 1, createdAt: -1 });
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

const listingReviewDecisionIdempotencySchema =
  new Schema<ListingReviewDecisionIdempotencyDocument>(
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
listingFingerprintGuardSchema.index({
  normalizedAddressHash: 1,
  contentFingerprintHash: 1,
  unitFingerprintHash: 1,
}, { unique: true });

const listingSubmissionAttemptLedgerSchema =
  new Schema<ListingSubmissionAttemptLedgerDocument>(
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
      | Model<ListingSubmissionIdempotencyDocument>
      | undefined) ??
    model<ListingSubmissionIdempotencyDocument>(
      'ListingSubmissionIdempotency',
      submissionIdempotencySchema,
    ),
  ListingReviewDecisionIdempotency:
    (mongoose.models.ListingReviewDecisionIdempotency as
      | Model<ListingReviewDecisionIdempotencyDocument>
      | undefined) ??
    model<ListingReviewDecisionIdempotencyDocument>(
      'ListingReviewDecisionIdempotency',
      listingReviewDecisionIdempotencySchema,
    ),
  ListingFingerprintGuard:
    (mongoose.models.ListingFingerprintGuard as
      | Model<ListingFingerprintGuardDocument>
      | undefined) ??
    model<ListingFingerprintGuardDocument>(
      'ListingFingerprintGuard',
      listingFingerprintGuardSchema,
    ),
  ListingSubmissionAttemptLedger:
    (mongoose.models.ListingSubmissionAttemptLedger as
      | Model<ListingSubmissionAttemptLedgerDocument>
      | undefined) ??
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
      failReviewDecisionBeforeIdempotencyStore?: () => boolean;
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
        const priorAttempts = await this.recordSubmissionAttempt(
          input.ownerId,
          now,
          session,
        );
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
              declaredNoBrokerage: current.draft.zeroBrokerageClaimed === true,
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
    const filter: Record<string, unknown> = {
      status: 'manual_review',
      ...(input.category ? { category: input.category } : {}),
      ...(cursor && submittedAtCursor
        ? {
            $or:
              input.order === 'oldest'
                ? [
                    { submittedAt: { $gt: submittedAtCursor } },
                    { submittedAt: submittedAtCursor, _id: { $gt: new Types.ObjectId(cursor.id) } },
                  ]
                : [
                    { submittedAt: { $lt: submittedAtCursor } },
                    { submittedAt: submittedAtCursor, _id: { $lt: new Types.ObjectId(cursor.id) } },
                  ],
          }
        : {}),
    };
    const records = input.reasonCode
      ? await this.models.Property.aggregate<PropertyDocument>([
          { $match: filter },
          { $sort: { submittedAt: direction, _id: direction } },
          {
            $addFields: {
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
          { $project: { latestAutomatedCheckObjectId: 0, latestReasonCheck: 0 } },
          { $limit: input.limit + 1 },
        ])
      : await this.models.Property.find(filter)
          .sort({ submittedAt: direction, _id: direction })
          .limit(input.limit + 1)
          .lean<PropertyDocument[]>();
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
      } else if (current.status !== 'manual_review') {
        stored = {
          ok: false,
          status: 409,
          code: 'STATE_CONFLICT',
          message: 'Only listings awaiting manual review can receive moderation decisions',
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
        const update = {
          $set: {
            status: toStatus,
            ...(toStatus === 'live' ? { liveAt: now } : {}),
          },
          $inc: { version: 1 },
        };
        const updated = await this.models.Property.findOneAndUpdate(
          {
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
          const [decisionRecord] = await this.models.ReviewDecision.create(
            [
              {
                targetType: 'property',
                targetId: input.listingId,
                reviewerId: input.actorId,
                decision: input.decision,
                standardizedReason: input.reasonCode,
                ...(input.note ? { notes: input.note } : {}),
                fromStatus: current.status,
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
                action: 'moderation_decision_applied',
                fromStatus: current.status,
                toStatus,
                version: updated.version,
                reasonCodes: [input.reasonCode],
                correlationId: input.correlationId,
                safeMetadata: {
                  decisionId: decision.id,
                  decision: input.decision,
                  notePresent: Boolean(input.note),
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
        ? this.models.PublisherDeclaration.findById(record.declarationId).lean<
            PublisherDeclarationDocument | null
          >()
        : Promise.resolve(null),
      record.latestAutomatedCheckRunId && Types.ObjectId.isValid(record.latestAutomatedCheckRunId)
        ? this.models.AutomatedCheck.findById(record.latestAutomatedCheckRunId).lean<
            AutomatedCheckDocument | null
          >()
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
  draft: record.draft,
  version: record.version,
  ...(record.createIdempotencyKey ? { createIdempotencyKey: record.createIdempotencyKey } : {}),
  ...(record.declarationId ? { declarationId: record.declarationId } : {}),
  ...(record.latestAutomatedCheckRunId
    ? { latestAutomatedCheckRunId: record.latestAutomatedCheckRunId }
    : {}),
  ...(record.submittedAt ? { submittedAt: record.submittedAt } : {}),
  ...(record.liveAt ? { liveAt: record.liveAt } : {}),
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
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
  trigger: 'submit',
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

const encodeReviewCursor = (listing: StoredListing) =>
  Buffer.from(
    JSON.stringify({
      submittedAt: (listing.submittedAt ?? listing.updatedAt).toISOString(),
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
  };
};

const toRequiredFieldSource = (
  listing: StoredListing,
  overrides: Partial<ListingRequiredFieldSource> = {},
): ListingRequiredFieldSource => {
  const source: ListingRequiredFieldSource = {
    category: listing.category,
    publisherRole: listing.publisherRole,
    ...overrides,
  };
  if (listing.draft.title !== undefined) source.title = listing.draft.title;
  if (listing.draft.location !== undefined) source.location = listing.draft.location;
  if (listing.draft.cost !== undefined) source.cost = listing.draft.cost;
  if (listing.draft.details !== undefined) source.details = listing.draft.details;
  if (listing.draft.policies !== undefined) source.policies = listing.draft.policies;
  if (listing.draft.amenities !== undefined) source.amenities = listing.draft.amenities;
  if (listing.draft.zeroBrokerageClaimed !== undefined) {
    source.zeroBrokerageClaimed = listing.draft.zeroBrokerageClaimed;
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
