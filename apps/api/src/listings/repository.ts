import type {
  AutomatedListingCheckDecision,
  AutomatedListingCheckReasonCode,
  ListingCategory,
  ListingDraftCreateRequest,
  ListingDraftUpdateRequest,
  ListingSubmissionResult,
  ListingState,
  PublisherRole,
} from '@rental/contracts';

export type ListingDraftData = Omit<ListingDraftCreateRequest, 'category'>;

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
  submittedAt?: Date;
  liveAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ListingPatchData = Omit<ListingDraftUpdateRequest, 'version' | 'targetStatus'>;

export type ListingDraftUpdateFailureReason =
  | 'not_found_or_forbidden'
  | 'invalid_state'
  | 'version_conflict';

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
  trigger: 'submit';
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
  ownerDraftSubmissionsLastHour: number;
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
  findListingByCreateIdempotencyKey(ownerId: string, key: string): Promise<StoredListing | null>;
  listListingsForOwner(ownerId: string): Promise<StoredListing[]>;
  updateListingDraft(input: {
    id: string;
    ownerId: string;
    expectedVersion: number;
    draft: ListingDraftData;
    category: ListingCategory;
  }): Promise<ListingDraftUpdateResult>;
  getDuplicateSignals(input: {
    listingId: string;
    ownerId: string;
    fingerprint: ListingFingerprintInput;
    now: Date;
  }): Promise<ListingDuplicateSignals>;
  submitListing(input: {
    ownerId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
    expectedVersion: number;
    declaration: PublisherDeclarationInput;
    checkRun: AutomatedCheckRunInput;
    fingerprint: ListingFingerprintInput;
    finalStatus: Extract<ListingState, 'live' | 'manual_review'> | 'draft';
    storedResult: ListingSubmissionStoredResult;
    correlationId?: string;
  }): Promise<ListingSubmissionPersistResult>;
}
