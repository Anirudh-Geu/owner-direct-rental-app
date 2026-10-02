import { createHash } from 'node:crypto';
import type { Environment } from '@rental/config';
import {
  getMissingListingRequiredFields,
  type AutomatedListingCheckProvider,
  type OwnerDashboardResponse,
  type OwnerLeadSummaryDto,
  type OwnerInventoryUnitCreateRequest,
  type OwnerInventoryUnitDto,
  type OwnerInventoryUnitPatchRequest,
  type OwnerListingOperation,
  type OwnerListingOperationRequest,
  type ListingEditSubmitRequest,
  type ListingDraftCreateRequest,
  type ListingDraftUpdateRequest,
  type ListingRequiredFieldSource,
  type OwnerListingDto,
  type OwnerPendingListingRevisionDto,
  type PublisherDeclarationAcceptanceRequest,
  type PublisherRole,
} from '@rental/contracts';
import { hashSensitiveValue } from '../auth/hash.js';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { MediaRepository } from '../media/repository.js';
import { DeterministicAutomatedListingCheckProvider } from './automatedChecks.js';
import type {
  ListingDraftData,
  ListingRepository,
  StoredInventoryUnit,
  StoredListing,
} from './repository.js';
import { classifyListingEdit } from './editClassification.js';

const availabilityConfirmationWindowMs = 14 * 24 * 60 * 60 * 1000;

export interface OwnerLeadSummaryProvider {
  ownerLeadSummaries(ownerId: string, listings: StoredListing[]): Promise<OwnerLeadSummaryDto[]>;
}

export class ListingService {
  constructor(
    private readonly repository: ListingRepository,
    private readonly media: MediaRepository,
    private readonly env: Environment,
    private readonly checkProvider: AutomatedListingCheckProvider = new DeterministicAutomatedListingCheckProvider(),
    private readonly leadSummaryProvider?: OwnerLeadSummaryProvider,
  ) {}

  async createDraft(
    user: AuthenticatedUser,
    input: ListingDraftCreateRequest,
    idempotencyKey?: string,
  ) {
    const publisherRole = publisherRoleFromActiveRole(user);
    if (idempotencyKey) {
      const existing = await this.repository.findListingByCreateIdempotencyKey(
        user.id,
        idempotencyKey,
      );
      if (existing) return toOwnerListingDto(existing);
    }

    const listing = await this.repository.createListing({
      ownerId: user.id,
      category: input.category,
      publisherRole,
      status: 'draft',
      draft: toDraftData(input),
      version: 1,
      ...(idempotencyKey ? { createIdempotencyKey: idempotencyKey } : {}),
    });
    return toOwnerListingDto(listing);
  }

  async listMine(user: AuthenticatedUser) {
    const listings = await this.repository.listListingsForOwner(user.id);
    return listings.map(toOwnerListingDto);
  }

  async getOwnerDashboard(user: AuthenticatedUser): Promise<OwnerDashboardResponse> {
    const listings = await this.repository.listListingsForOwner(user.id);
    const leads = this.leadSummaryProvider
      ? await this.leadSummaryProvider.ownerLeadSummaries(user.id, listings)
      : [];
    const totals = {
      live: listings.filter((listing) => listing.status === 'live').length,
      paused: listings.filter((listing) => listing.status === 'paused').length,
      occupied: listings.filter((listing) => listing.status === 'occupied').length,
      expired: listings.filter((listing) => listing.status === 'expired').length,
      needsAttention: listings.filter((listing) =>
        ['changes_required', 'rejected', 'expired'].includes(listing.status),
      ).length,
    };
    return {
      totals,
      metrics: {
        activeListings: totals.live,
        totalViews: 0,
        totalFavorites: 0,
        contactRequests: leads.reduce((sum, lead) => sum + lead.contactRequests, 0),
        visitRequests: leads.reduce((sum, lead) => sum + lead.visitRequests, 0),
      },
      listings: listings.map(toOwnerListingDto),
      leads,
    };
  }

  async getOwned(user: AuthenticatedUser, listingId: string) {
    return toOwnerListingDto(await this.getOwnedListing(user, listingId));
  }

  async getEditableState(user: AuthenticatedUser, listingId: string) {
    const listing = await this.getOwnedListing(user, listingId);
    const mediaOrderVersion = await this.media.getListingOrderVersion(listing.id, user.id);
    return { listing: toOwnerListingDto(listing), mediaOrderVersion };
  }

  async updateDraft(user: AuthenticatedUser, listingId: string, input: ListingDraftUpdateRequest) {
    const current = await this.getOwnedListing(user, listingId);
    if (input.targetStatus && input.targetStatus !== 'draft') {
      throw new AppError(
        409,
        'STATE_CONFLICT',
        'Use the listing submission endpoint for publication transitions',
      );
    }

    const result = await this.repository.updateListingDraft({
      id: current.id,
      ownerId: user.id,
      expectedVersion: input.version,
      category: input.category ?? current.category,
      draft: mergeDraftData(current.draft, toPatchData(input)),
    });
    if (!result.ok) throw updateFailureToError(result, input.version);
    return toOwnerListingDto(result.listing);
  }

  async submitDraft(
    user: AuthenticatedUser,
    listingId: string,
    input: PublisherDeclarationAcceptanceRequest,
    idempotencyKey?: string,
    requestContext: { ipAddress?: string; deviceId?: string; correlationId?: string } = {},
  ) {
    if (!idempotencyKey) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Idempotency-Key is required');
    }
    if (!user.phoneVerified) {
      throw new AppError(403, 'FORBIDDEN', 'Phone verification is required before submission');
    }
    if (input.declarationTextVersion !== this.env.LISTING_DECLARATION_VERSION) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Current publisher declaration is required', {
        expectedVersion: this.env.LISTING_DECLARATION_VERSION,
        receivedVersion: input.declarationTextVersion,
      });
    }

    const now = new Date();
    const persisted = await this.repository.submitListing({
      ownerId: user.id,
      listingId,
      idempotencyKey,
      requestFingerprint: submissionRequestFingerprint({
        ownerId: user.id,
        listingId,
        body: input,
      }),
      expectedVersion: input.version,
      declaration: {
        userId: user.id,
        declarationTextVersion: this.env.LISTING_DECLARATION_VERSION,
        declarationTextHash: hashText(this.env.LISTING_DECLARATION_TEXT),
        declaredAge18: Boolean(user.age18DeclaredAt),
        termsVersion: this.env.LEGAL_TERMS_VERSION,
        acceptedAt: now,
        ...(requestContext.ipAddress
          ? { ipHash: hashSensitiveValue(requestContext.ipAddress, this.env.PHONE_HASH_PEPPER) }
          : {}),
        ...(requestContext.deviceId
          ? { deviceHash: hashSensitiveValue(requestContext.deviceId, this.env.PHONE_HASH_PEPPER) }
          : {}),
      },
      checkProvider: this.checkProvider,
      fingerprintPepper:
        this.env.LISTING_FINGERPRINT_PEPPER ??
        this.env.PHONE_HASH_PEPPER ??
        'test-listing-fingerprint-pepper',
      ...(requestContext.correlationId ? { correlationId: requestContext.correlationId } : {}),
    });
    if (!persisted.ok) {
      if (persisted.reason === 'idempotency_conflict') {
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was already used for a different listing submission request',
        );
      }
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'A listing submission with this Idempotency-Key is already in progress',
      );
    }
    if (!persisted.stored.ok) {
      throw new AppError(
        persisted.stored.status,
        persisted.stored.code,
        persisted.stored.message,
        persisted.stored.details,
      );
    }
    return persisted.stored.data;
  }

  async submitEdit(
    user: AuthenticatedUser,
    listingId: string,
    input: ListingEditSubmitRequest,
    idempotencyKey?: string,
    requestContext: { correlationId?: string } = {},
  ) {
    if (!idempotencyKey) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Idempotency-Key is required');
    }
    const current = await this.getOwnedListing(user, listingId);
    if (current.status !== 'live') {
      throw new AppError(409, 'STATE_CONFLICT', 'Only live listings can use safe edit review', {
        currentStatus: current.status,
      });
    }
    const proposedCategory = input.category ?? current.category;
    const proposedDraft = mergeDraftData(current.draft, input.patch);
    const classification = classifyListingEdit(
      { ...current.draft, category: current.category },
      { ...proposedDraft, category: proposedCategory },
    );
    if (classification.classification === 'prohibited') {
      throw new AppError(400, 'VALIDATION_FAILED', 'This listing edit is not supported', {
        changedFields: classification.changedFields,
      });
    }

    const persisted = await this.repository.submitListingEdit({
      ownerId: user.id,
      listingId,
      idempotencyKey,
      requestFingerprint: editRequestFingerprint({
        ownerId: user.id,
        listingId,
        body: input,
      }),
      expectedVersion: input.expectedVersion,
      ...(input.expectedMediaOrderVersion !== undefined
        ? { expectedMediaOrderVersion: input.expectedMediaOrderVersion }
        : {}),
      draft: proposedDraft,
      category: proposedCategory,
      classification: classification.classification,
      changedFields: classification.changedFields,
      checkProvider: this.checkProvider,
      fingerprintPepper:
        this.env.LISTING_FINGERPRINT_PEPPER ??
        this.env.PHONE_HASH_PEPPER ??
        'test-listing-fingerprint-pepper',
      ...(requestContext.correlationId ? { correlationId: requestContext.correlationId } : {}),
    });
    if (!persisted.ok) {
      if (persisted.reason === 'idempotency_conflict') {
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was already used for a different listing edit request',
        );
      }
      throw new AppError(
        409,
        'REQUEST_IN_PROGRESS',
        'An identical listing edit request is still in progress; retry with the same Idempotency-Key',
      );
    }
    if (!persisted.stored.ok) {
      throw new AppError(
        persisted.stored.status,
        persisted.stored.code,
        persisted.stored.message,
        persisted.stored.details,
      );
    }
    return persisted.stored.data;
  }

  async cancelPendingEdit(
    user: AuthenticatedUser,
    listingId: string,
    input: { expectedVersion: number },
    correlationId?: string,
  ) {
    const current = await this.getOwnedListing(user, listingId);
    const result = await this.repository.cancelPendingListingRevision({
      ownerId: user.id,
      listingId: current.id,
      expectedVersion: input.expectedVersion,
      ...(correlationId ? { correlationId } : {}),
    });
    if (!result.ok) throw updateFailureToError(result, input.expectedVersion);
    return toOwnerListingDto(result.listing);
  }

  async applyOwnerOperation(
    user: AuthenticatedUser,
    listingId: string,
    operation: OwnerListingOperation,
    input: OwnerListingOperationRequest,
    correlationId?: string,
  ) {
    const now = new Date();
    const result = await this.repository.updateListingOperationalState({
      ownerId: user.id,
      listingId,
      expectedVersion: input.expectedVersion,
      operation,
      now,
      nextConfirmationDueAt: new Date(now.getTime() + availabilityConfirmationWindowMs),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.availabilityDate ? { availabilityDate: input.availabilityDate } : {}),
      ...(correlationId ? { correlationId } : {}),
    });
    if (!result.ok) throw updateFailureToError(result, input.expectedVersion);
    return toOwnerListingDto(result.listing);
  }

  async listInventoryUnits(user: AuthenticatedUser, listingId: string) {
    await this.getOwnedListing(user, listingId);
    return (await this.repository.listInventoryUnits(user.id, listingId)).map(
      toOwnerInventoryUnitDto,
    );
  }

  async createInventoryUnit(
    user: AuthenticatedUser,
    listingId: string,
    input: OwnerInventoryUnitCreateRequest,
  ) {
    const result = await this.repository.createInventoryUnit({
      ownerId: user.id,
      listingId,
      expectedListingVersion: input.expectedListingVersion,
      unit: input,
    });
    if (!result.ok) throw updateFailureToError(result, input.expectedListingVersion);
    return toOwnerInventoryUnitDto(result.unit);
  }

  async updateInventoryUnit(
    user: AuthenticatedUser,
    listingId: string,
    unitId: string,
    input: OwnerInventoryUnitPatchRequest,
  ) {
    const result = await this.repository.updateInventoryUnit({
      ownerId: user.id,
      listingId,
      unitId,
      patch: input,
    });
    if (!result.ok) {
      if (result.reason === 'version_conflict') {
        throw new AppError(409, 'VERSION_CONFLICT', 'Inventory unit has changed', {
          ...(result.currentVersion !== undefined
            ? { expectedVersion: result.currentVersion }
            : {}),
          receivedVersion: input.expectedVersion,
        });
      }
      throw new AppError(404, 'NOT_FOUND', 'Inventory unit was not found');
    }
    return toOwnerInventoryUnitDto(result.unit);
  }

  async deleteInventoryUnit(user: AuthenticatedUser, listingId: string, unitId: string) {
    const result = await this.repository.deleteInventoryUnit({
      ownerId: user.id,
      listingId,
      unitId,
    });
    if (!result.ok) throw new AppError(404, 'NOT_FOUND', 'Inventory unit was not found');
    return { removed: true as const };
  }

  private async getOwnedListing(user: AuthenticatedUser, listingId: string) {
    const listing = await this.repository.findListingById(listingId);
    if (!listing || listing.ownerId !== user.id) {
      throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    }
    return listing;
  }
}

export const toOwnerListingDto = (listing: StoredListing): OwnerListingDto => ({
  id: listing.id,
  ownerId: listing.ownerId,
  category: listing.category,
  publisherRole: listing.publisherRole,
  status: listing.status,
  draft: listing.draft ?? {},
  missingRequiredFields: getMissingListingRequiredFields(toRequiredFieldSource(listing)),
  version: listing.version,
  ...(listing.pendingRevision
    ? { pendingRevision: toOwnerPendingRevisionDto(listing.pendingRevision) }
    : {}),
  ...(listing.freshness
    ? {
        freshness: {
          ...(listing.freshness.lastConfirmedAt
            ? { lastConfirmedAt: listing.freshness.lastConfirmedAt.toISOString() }
            : {}),
          ...(listing.freshness.nextConfirmationDueAt
            ? { nextConfirmationDueAt: listing.freshness.nextConfirmationDueAt.toISOString() }
            : {}),
          ...(listing.freshness.staleSuppressedAt
            ? { staleSuppressedAt: listing.freshness.staleSuppressedAt.toISOString() }
            : {}),
        },
      }
    : {}),
  createdAt: listing.createdAt.toISOString(),
  updatedAt: listing.updatedAt.toISOString(),
});

export const toOwnerInventoryUnitDto = (unit: StoredInventoryUnit): OwnerInventoryUnitDto => ({
  id: unit.id,
  listingId: unit.listingId,
  status: unit.status,
  ...(unit.roomType ? { roomType: unit.roomType } : {}),
  ...(unit.occupancy !== undefined ? { occupancy: unit.occupancy } : {}),
  ...(unit.totalBeds !== undefined ? { totalBeds: unit.totalBeds } : {}),
  ...(unit.availableBeds !== undefined ? { availableBeds: unit.availableBeds } : {}),
  ...(unit.rentOverrideRupees !== undefined ? { rentOverrideRupees: unit.rentOverrideRupees } : {}),
  ...(unit.availabilityDate ? { availabilityDate: unit.availabilityDate } : {}),
  ...(unit.genderPolicy ? { genderPolicy: unit.genderPolicy } : {}),
  version: unit.version,
  createdAt: unit.createdAt.toISOString(),
  updatedAt: unit.updatedAt.toISOString(),
});

export const toOwnerPendingRevisionDto = (
  revision: NonNullable<StoredListing['pendingRevision']>,
): OwnerPendingListingRevisionDto => ({
  id: revision.id,
  status: revision.status,
  baseVersion: revision.baseVersion,
  revisionVersion: revision.revisionVersion,
  changedFields: revision.changedFields,
  manualReviewRequired: revision.status === 'manual_review',
  reasonCodes: revision.reasonCodes,
  messages: revision.messages,
  submittedAt: revision.submittedAt.toISOString(),
  updatedAt: revision.updatedAt.toISOString(),
});

const publisherRoleFromActiveRole = (user: AuthenticatedUser): PublisherRole => {
  if (user.activeRole === 'owner') return 'property_owner';
  if (user.activeRole === 'pg_manager') return 'pg_manager';
  throw new AppError(
    403,
    'FORBIDDEN',
    'Switch to an owner or PG manager role before managing listings',
  );
};

const toDraftData = (input: ListingDraftCreateRequest): ListingDraftData => {
  const { category, ...draft } = input;
  void category;
  return draft;
};

const toPatchData = (input: ListingDraftUpdateRequest): ListingDraftData => {
  const { version, targetStatus, category, ...patch } = input;
  void version;
  void targetStatus;
  void category;
  return patch;
};

const mergeDraftData = (current: ListingDraftData, patch: ListingDraftData): ListingDraftData => ({
  ...current,
  ...patch,
  ...(patch.location
    ? {
        location: {
          ...current.location,
          ...patch.location,
          address: { ...current.location?.address, ...patch.location.address },
        },
      }
    : {}),
  ...(patch.cost ? { cost: { ...current.cost, ...patch.cost } } : {}),
  ...(patch.details ? { details: { ...current.details, ...patch.details } } : {}),
  ...(patch.policies ? { policies: { ...current.policies, ...patch.policies } } : {}),
});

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

export const getPublisherRoleForTest = (activeRole: AuthenticatedUser['activeRole']) =>
  activeRole === 'pg_manager' ? ('pg_manager' as const) : ('property_owner' as const);

const updateFailureToError = (
  failure: Exclude<Awaited<ReturnType<ListingRepository['updateListingDraft']>>, { ok: true }>,
  receivedVersion: number,
) => {
  if (failure.reason === 'not_found_or_forbidden') {
    return new AppError(404, 'NOT_FOUND', 'Listing was not found');
  }
  if (failure.reason === 'invalid_state') {
    return new AppError(
      409,
      'STATE_CONFLICT',
      'Only private draft listings can be autosaved',
      failure.currentStatus ? { currentStatus: failure.currentStatus } : undefined,
    );
  }
  return new AppError(
    409,
    'VERSION_CONFLICT',
    'Listing draft has changed since this version was loaded',
    {
      ...(failure.currentVersion !== undefined ? { expectedVersion: failure.currentVersion } : {}),
      receivedVersion,
    },
  );
};

const submissionRequestFingerprint = (input: {
  ownerId: string;
  listingId: string;
  body: PublisherDeclarationAcceptanceRequest;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'POST',
        path: `/listings/${input.listingId}/submit`,
        ownerId: input.ownerId,
        body: input.body,
      }),
    )
    .digest('hex');

const editRequestFingerprint = (input: {
  ownerId: string;
  listingId: string;
  body: ListingEditSubmitRequest;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'POST',
        path: `/listings/${input.listingId}/edit`,
        ownerId: input.ownerId,
        body: input.body,
      }),
    )
    .digest('hex');

const hashText = (value: string) => createHash('sha256').update(value).digest('hex');

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};
