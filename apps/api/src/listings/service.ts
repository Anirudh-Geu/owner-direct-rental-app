import {
  getMissingListingRequiredFields,
  type ListingDraftCreateRequest,
  type ListingDraftUpdateRequest,
  type ListingRequiredFieldSource,
  type OwnerListingDto,
  type PublisherRole,
} from '@rental/contracts';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { ListingDraftData, ListingRepository, StoredListing } from './repository.js';

export class ListingService {
  constructor(private readonly repository: ListingRepository) {}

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
        'Phase 3A does not expose publication or review transitions',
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

  private async getOwnedListing(user: AuthenticatedUser, listingId: string) {
    const listing = await this.repository.findListingById(listingId);
    if (!listing || listing.ownerId !== user.id)
      throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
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

const toRequiredFieldSource = (listing: StoredListing): ListingRequiredFieldSource => {
  const source: ListingRequiredFieldSource = {
    category: listing.category,
    publisherRole: listing.publisherRole,
  };
  if (listing.draft.title !== undefined) source.title = listing.draft.title;
  if (listing.draft.location !== undefined) source.location = listing.draft.location;
  if (listing.draft.cost !== undefined) source.cost = listing.draft.cost;
  if (listing.draft.details !== undefined) source.details = listing.draft.details;
  if (listing.draft.policies !== undefined) source.policies = listing.draft.policies;
  if (listing.draft.amenities !== undefined) source.amenities = listing.draft.amenities;
  if (listing.draft.zeroBrokerageClaimed !== undefined)
    source.zeroBrokerageClaimed = listing.draft.zeroBrokerageClaimed;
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
      'Only private draft listings can be autosaved in Phase 3A',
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
