import type {
  AdminListingReviewDecision,
  AdminListingReviewFilters,
  AdminListingReviewReasonCode,
  AutomatedListingCheckProvider,
  AutomatedListingCheckDecision,
  AutomatedListingCheckReasonCode,
  ListingEditChangedField,
  ListingEditClass,
  InventoryUnitStatus,
  ListingEditSubmitResult,
  ListingPendingRevisionStatus,
  ListingCategory,
  ListingDraftCreateRequest,
  ListingDraftUpdateRequest,
  ListingSubmissionResult,
  ListingState,
  PublicListingQuery,
  PublicMapQuery,
  OwnerInventoryUnitCreateRequest,
  OwnerInventoryUnitPatchRequest,
  PublisherRole,
} from '@rental/contracts';

export type ListingDraftData = Omit<ListingDraftCreateRequest, 'category'>;

export interface StoredPendingListingRevision {
  id: string;
  status: ListingPendingRevisionStatus;
  draft: ListingDraftData;
  category: ListingCategory;
  baseVersion: number;
  revisionVersion: number;
  changedFields: ListingEditChangedField[];
  automatedCheckRunId?: string;
  checkResult?: AutomatedListingCheckDecision;
  reasonCodes: AutomatedListingCheckReasonCode[];
  messages: string[];
  proposedFingerprint?: ListingFingerprintInput;
  previousFingerprint?: ListingFingerprintInput;
  submittedAt: Date;
  updatedAt: Date;
  supersededAt?: Date;
}

export interface StoredListing {
  id: string;
  ownerId: string;
  category: ListingCategory;
  publisherRole: PublisherRole;
  status: ListingState;
  draft: ListingDraftData;
  version: number;
  createIdempotencyKey?: string;
  declarationId?: string;
  latestAutomatedCheckRunId?: string;
  pendingRevision?: StoredPendingListingRevision;
  submittedAt?: Date;
  liveAt?: Date;
  freshness?: {
    lastConfirmedAt?: Date;
    nextConfirmationDueAt?: Date;
    staleSuppressedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredInventoryUnit {
  id: string;
  listingId: string;
  ownerId: string;
  status: InventoryUnitStatus;
  roomType?: string;
  occupancy?: number;
  totalBeds?: number;
  availableBeds?: number;
  rentOverrideRupees?: number;
  availabilityDate?: string;
  genderPolicy?: 'male' | 'female' | 'any' | 'family' | 'other';
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredPublisherDeclaration {
  id: string;
  userId: string;
  propertyId: string;
  publisherRole: PublisherRole;
  declarationTextVersion: string;
  declarationTextHash: string;
  declaredAge18: boolean;
  declaredNoBrokerage: boolean;
  termsVersion: string;
  acceptedAt: Date;
}

export interface StoredAutomatedCheckRun {
  id: string;
  runId: string;
  propertyId: string;
  triggeredBy: string;
  trigger: 'submit' | 'edit';
  revisionId?: string;
  result: AutomatedListingCheckDecision;
  reasonCodes: AutomatedListingCheckReasonCode[];
  messages: string[];
  createdAt: Date;
}

export interface StoredReviewDecision {
  id: string;
  targetId: string;
  reviewerId: string;
  decision: AdminListingReviewDecision;
  fromStatus: ListingState;
  toStatus: ListingState;
  reasonCode: AdminListingReviewReasonCode;
  note?: string;
  listingVersion: number;
  correlationId?: string;
  createdAt: Date;
}

export interface StoredListingAuditEvent {
  id: string;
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
  createdAt: Date;
}

export interface ListingReviewSnapshot {
  listing: StoredListing;
  declaration?: StoredPublisherDeclaration;
  latestCheck?: StoredAutomatedCheckRun;
  decisions: StoredReviewDecision[];
  auditEvents: StoredListingAuditEvent[];
}

export type ListingReviewDecisionStoredResult =
  | {
      ok: true;
      status: 200;
      decision: StoredReviewDecision;
      listing: StoredListing;
    }
  | {
      ok: false;
      status: number;
      code: 'VALIDATION_FAILED' | 'VERSION_CONFLICT' | 'STATE_CONFLICT' | 'NOT_FOUND';
      message: string;
      details?: unknown;
    };

export type ListingReviewDecisionPersistResult =
  | { ok: true; stored: ListingReviewDecisionStoredResult }
  | { ok: false; reason: 'idempotency_conflict' | 'in_progress' };

export type ListingEditStoredResult =
  | { ok: true; status: number; data: ListingEditSubmitResult; listing: StoredListing }
  | {
      ok: false;
      status: number;
      code:
        | 'VALIDATION_FAILED'
        | 'VERSION_CONFLICT'
        | 'STATE_CONFLICT'
        | 'NOT_FOUND'
        | 'IDEMPOTENCY_CONFLICT';
      message: string;
      details?: unknown;
    };

export type ListingEditPersistResult =
  | { ok: true; stored: ListingEditStoredResult }
  | { ok: false; reason: 'idempotency_conflict' | 'in_progress' };

export class InvalidReviewCursorError extends Error {
  constructor() {
    super('Review queue cursor is invalid');
    this.name = 'InvalidReviewCursorError';
  }
}

export class InvalidPublicListingCursorError extends Error {
  constructor() {
    super('Public listing cursor is invalid');
    this.name = 'InvalidPublicListingCursorError';
  }
}

export type ListingPatchData = Omit<ListingDraftUpdateRequest, 'version' | 'targetStatus'>;

export type ListingDraftUpdateFailureReason =
  'not_found_or_forbidden' | 'invalid_state' | 'version_conflict';

export type ListingDraftUpdateResult =
  | { ok: true; listing: StoredListing }
  | {
      ok: false;
      reason: ListingDraftUpdateFailureReason;
      currentVersion?: number;
      currentStatus?: ListingState;
    };

export interface PublisherDeclarationInput {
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

export interface AutomatedCheckRunInput {
  propertyId: string;
  triggeredBy: string;
  trigger: 'submit' | 'edit';
  revisionId?: string;
  result: AutomatedListingCheckDecision;
  reasonCodes: AutomatedListingCheckReasonCode[];
  evidence: Record<string, unknown>;
  messages: string[];
  createdAt: Date;
}

export interface ListingFingerprintInput {
  listingId: string;
  ownerId: string;
  category: ListingCategory;
  normalizedAddressHash: string;
  contentFingerprintHash: string;
  unitFingerprintHash: string;
  createdAt: Date;
}

export interface ListingDuplicateSignals {
  exactFingerprintMatches: number;
  recentSubmissionAttemptsLastHour: number;
}

export type ListingSubmissionStoredResult =
  | { ok: true; status: number; data: ListingSubmissionResult }
  | {
      ok: false;
      status: number;
      code:
        | 'VALIDATION_FAILED'
        | 'VERSION_CONFLICT'
        | 'STATE_CONFLICT'
        | 'NOT_FOUND'
        | 'IDEMPOTENCY_CONFLICT';
      message: string;
      details?: unknown;
    };

export type ListingSubmissionPersistResult =
  | { ok: true; stored: ListingSubmissionStoredResult }
  | { ok: false; reason: 'idempotency_conflict' | 'in_progress' };

export interface ListingRepository {
  createListing(
    input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredListing>;
  findListingById(id: string): Promise<StoredListing | null>;
  findLivePublicListingById(id: string): Promise<StoredListing | null>;
  listPublicListings(input: PublicListingQuery): Promise<{
    results: StoredListing[];
    nextCursor?: string;
  }>;
  listPublicMapListings(input: PublicMapQuery): Promise<StoredListing[]>;
  findListingByCreateIdempotencyKey(ownerId: string, key: string): Promise<StoredListing | null>;
  listListingsForOwner(ownerId: string): Promise<StoredListing[]>;
  updateListingOperationalState(input: {
    ownerId: string;
    listingId: string;
    expectedVersion: number;
    operation: 'pause' | 'renew' | 'mark_rented' | 'republish';
    now: Date;
    nextConfirmationDueAt: Date;
    reason?: string;
    availabilityDate?: string;
    correlationId?: string;
  }): Promise<ListingDraftUpdateResult>;
  listInventoryUnits(ownerId: string, listingId: string): Promise<StoredInventoryUnit[]>;
  createInventoryUnit(input: {
    ownerId: string;
    listingId: string;
    expectedListingVersion: number;
    unit: OwnerInventoryUnitCreateRequest;
  }): Promise<
    | { ok: true; unit: StoredInventoryUnit }
    | {
        ok: false;
        reason: ListingDraftUpdateFailureReason;
        currentVersion?: number;
        currentStatus?: ListingState;
      }
  >;
  updateInventoryUnit(input: {
    ownerId: string;
    listingId: string;
    unitId: string;
    patch: OwnerInventoryUnitPatchRequest;
  }): Promise<
    | { ok: true; unit: StoredInventoryUnit }
    | { ok: false; reason: 'not_found_or_forbidden' | 'version_conflict'; currentVersion?: number }
  >;
  deleteInventoryUnit(input: {
    ownerId: string;
    listingId: string;
    unitId: string;
  }): Promise<{ ok: true } | { ok: false; reason: 'not_found_or_forbidden' }>;
  suppressStaleListings(input: {
    now: Date;
    dueBefore: Date;
    limit: number;
  }): Promise<StoredListing[]>;
  updateListingDraft(input: {
    id: string;
    ownerId: string;
    expectedVersion: number;
    draft: ListingDraftData;
    category: ListingCategory;
  }): Promise<ListingDraftUpdateResult>;
  submitListingEdit(input: {
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
    expectedVersion: number;
    expectedMediaOrderVersion?: number;
    draft: ListingDraftData;
    category: ListingCategory;
    classification: ListingEditClass;
    changedFields: ListingEditChangedField[];
    checkProvider: AutomatedListingCheckProvider;
    fingerprintPepper: string;
    correlationId?: string;
  }): Promise<ListingEditPersistResult>;
  cancelPendingListingRevision(input: {
    ownerId: string;
    listingId: string;
    expectedVersion: number;
    correlationId?: string;
  }): Promise<ListingDraftUpdateResult>;
  submitListing(input: {
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
    expectedVersion: number;
    declaration: Omit<
      PublisherDeclarationInput,
      'propertyId' | 'publisherRole' | 'declaredNoBrokerage'
    >;
    checkProvider: AutomatedListingCheckProvider;
    fingerprintPepper: string;
    correlationId?: string;
  }): Promise<ListingSubmissionPersistResult>;
  listReviewQueue(input: AdminListingReviewFilters): Promise<{
    results: ListingReviewSnapshot[];
    nextCursor?: string;
  }>;
  getReviewSnapshot(listingId: string): Promise<ListingReviewSnapshot | null>;
  decideListingReview(input: {
    actorId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
    decision: AdminListingReviewDecision;
    reasonCode: AdminListingReviewReasonCode;
    note?: string;
    expectedVersion: number;
    correlationId?: string;
  }): Promise<ListingReviewDecisionPersistResult>;
}
