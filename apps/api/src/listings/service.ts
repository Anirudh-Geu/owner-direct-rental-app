import { createHash } from 'node:crypto';
import type { Environment } from '@rental/config';
import {
  currentPublisherDeclaration,
  getMissingListingRequiredFields,
  type AutomatedListingCheckProvider,
  type ListingDraftCreateRequest,
  type ListingDraftUpdateRequest,
  type ListingRequiredFieldSource,
  type ListingSubmissionResult,
  type OwnerListingDto,
  type PublisherDeclarationAcceptanceRequest,
  type PublisherRole,
} from '@rental/contracts';
import { hashSensitiveValue, opaqueId } from '../auth/hash.js';
import { AppError } from '../errors.js';
import type { MediaRepository } from '../media/repository.js';
import type { AuthenticatedUser } from '../types.js';
import { DeterministicAutomatedListingCheckProvider } from './automatedChecks.js';
import type { ListingDraftData, ListingRepository, StoredListing } from './repository.js';

export class ListingService {
  constructor(
    private readonly repository: ListingRepository,
    private readonly media: MediaRepository,
    private readonly env: Environment,
    private readonly checkProvider: AutomatedListingCheckProvider =
      new DeterministicAutomatedListingCheckProvider(),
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

  async getOwned(user: AuthenticatedUser, listingId: string) {
    return toOwnerListingDto(await this.getOwnedListing(user, listingId));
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

    const listing = await this.getOwnedListing(user, listingId);
    const media = await this.media.listActiveForListing(listing.id, user.id);
    const now = new Date();
    const fieldSource = toRequiredFieldSource(listing, {
      publisherDeclarationAccepted: input.declarationAccepted,
      termsAccepted: input.termsAccepted,
      guidedPhotoLabels: media.map((asset) => asset.guidedLabel).filter(Boolean) as string[],
    });
    const fingerprint = fingerprintForListing(listing, now);
    const duplicateSignals = await this.repository.getDuplicateSignals({
      listingId: listing.id,
      ownerId: user.id,
      fingerprint,
      now,
    });
    const check = await this.checkProvider.run({
      listing: {
        ...fieldSource,
        id: listing.id,
        ownerId: listing.ownerId,
        version: listing.version,
        status: listing.status,
      },
      media: media.map((asset) => ({
        id: asset.id,
        ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
      })),
      duplicateSignals,
    });

    const checkRunId = opaqueId();
    const finalStatus =
      check.decision === 'passed_publish'
        ? 'live'
        : check.decision === 'manual_review'
          ? 'manual_review'
          : 'draft';
    const baseResult: ListingSubmissionResult = {
      listingId: listing.id,
      status: finalStatus,
      version: finalStatus === 'draft' ? listing.version : listing.version + 1,
      manualReviewRequired: finalStatus === 'manual_review',
      reasonCodes: check.reasonCodes,
      messages: check.messages,
      checkRunId,
      submittedAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const storedResult =
      finalStatus === 'draft'
        ? {
            ok: false as const,
            status: 400,
            code: 'VALIDATION_FAILED' as const,
            message: 'Listing requires changes before submission',
            details: baseResult,
          }
        : {
            ok: true as const,
            status: 200,
            data: baseResult,
          };

    const persisted = await this.repository.submitListing({
      ownerId: user.id,
      listingId: listing.id,
      idempotencyKey,
      requestFingerprint: submissionRequestFingerprint({
        ownerId: user.id,
        listingId: listing.id,
        body: input,
      }),
      expectedVersion: input.version,
      declaration: {
        userId: user.id,
        propertyId: listing.id,
        publisherRole: listing.publisherRole,
        declarationTextVersion: this.env.LISTING_DECLARATION_VERSION,
        declarationTextHash: hashText(currentPublisherDeclaration.text),
        declaredAge18: Boolean(user.age18DeclaredAt),
        declaredNoBrokerage: listing.draft.zeroBrokerageClaimed === true,
        termsVersion: this.env.LEGAL_TERMS_VERSION,
        acceptedAt: now,
        ...(requestContext.ipAddress
          ? { ipHash: hashSensitiveValue(requestContext.ipAddress, this.env.PHONE_HASH_PEPPER) }
          : {}),
        ...(requestContext.deviceId
          ? { deviceHash: hashSensitiveValue(requestContext.deviceId, this.env.PHONE_HASH_PEPPER) }
          : {}),
      },
      checkRun: {
        propertyId: listing.id,
        triggeredBy: user.id,
        trigger: 'submit',
        result: check.decision,
        reasonCodes: check.reasonCodes,
        evidence: check.evidence,
        messages: check.messages,
        createdAt: now,
      },
      fingerprint,
      finalStatus,
      storedResult,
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
  draft: listing.draft,
  missingRequiredFields: getMissingListingRequiredFields(toRequiredFieldSource(listing)),
  version: listing.version,
  createdAt: listing.createdAt.toISOString(),
  updatedAt: listing.updatedAt.toISOString(),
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

const fingerprintForListing = (listing: StoredListing, createdAt: Date) => {
  const draft = listing.draft;
  const address = [
    draft.location?.address?.addressLine1,
    draft.location?.address?.addressLine2,
    draft.location?.address?.locality,
    draft.location?.address?.city,
    draft.location?.address?.postalCode,
  ]
    .filter((value): value is string => typeof value === 'string')
    .map(normalizeText)
    .join('|');
  const content = [draft.title, draft.location?.publicLocationLabel, draft.cost?.baseRentRupees]
    .map((value) => normalizeText(String(value ?? '')))
    .join('|');
  const unit = [
    listing.category,
    draft.details?.bhk,
    draft.details?.roomCount,
    draft.details?.floor,
    draft.details?.roomType,
    draft.details?.sharingCount,
    draft.details?.availabilityDate,
  ]
    .map((value) => normalizeText(String(value ?? '')))
    .join('|');
  return {
    listingId: listing.id,
    ownerId: listing.ownerId,
    category: listing.category,
    normalizedAddressHash: hashText(address),
    contentFingerprintHash: hashText(content),
    unitFingerprintHash: hashText(unit),
    createdAt,
  };
};

const hashText = (value: string) => createHash('sha256').update(value).digest('hex');
const normalizeText = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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
