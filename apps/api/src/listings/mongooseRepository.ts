import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import {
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
import type {
  ListingDraftData,
  ListingRepository,
  ListingDuplicateSignals,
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
    | 'automated_check_completed';
  fromStatus?: ListingState;
  toStatus?: ListingState;
  version: number;
  reasonCodes: AutomatedListingCheckReasonCode[];
  correlationId?: string;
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
    linkedDecisionId: String,
    retainUntil: Date,
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'reviewDecisions' },
);
reviewDecisionSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
reviewDecisionSchema.index({ reviewerId: 1, createdAt: -1 });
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
