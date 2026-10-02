import {
  FavoriteListingDtoSchema,
  PublicListingDetailResponseSchema,
  PublicListingDtoSchema,
  PublicListingListResponseSchema,
  PublicListingMediaResponseSchema,
  PublicMapPointDtoSchema,
  PublicMapResponseSchema,
  PublicMediaDtoSchema,
  SavedSearchDtoSchema,
  SavedSearchListResponseSchema,
  type MediaProvider,
  type PublicCostDto,
  type PublicListingDetailsDto,
  type PublicListingDto,
  type PublicListingFilters,
  type PublicListingPoliciesDto,
  type PublicListingQuery,
  type PublicMapPointDto,
  type PublicMapQuery,
  type PublicMediaDto,
  type SavedSearchCreateRequest,
  type SavedSearchPatchRequest,
} from '@rental/contracts';
import type { Environment } from '@rental/config';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { ListingRepository, StoredListing } from '../listings/repository.js';
import { InvalidPublicListingCursorError } from '../listings/repository.js';
import type { MediaRepository, StoredMediaAsset } from '../media/repository.js';
import {
  InvalidDiscoveryCursorError,
  toSavedSearchDto,
  type DiscoveryRepository,
  type StoredFavorite,
} from './repository.js';

const savedSearchLimit = 25;

export class DiscoveryService {
  constructor(
    private readonly env: Environment,
    private readonly listings: ListingRepository,
    private readonly media: MediaRepository,
    private readonly mediaProvider: MediaProvider,
    private readonly discovery: DiscoveryRepository,
  ) {}

  async discover(input: PublicListingQuery) {
    return this.listPublic(input);
  }

  async search(input: PublicListingQuery) {
    return this.listPublic(input);
  }

  async getPublicListing(listingId: string) {
    const listing = await this.listings.findLivePublicListingById(listingId);
    if (!listing) throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    const media = await this.publicMediaFor(listing);
    return PublicListingDetailResponseSchema.parse({
      listing: toPublicListingDto(listing, media, true, this.env.SAFETY_WARNING_TEXT),
    });
  }

  async getPublicMedia(listingId: string) {
    const listing = await this.listings.findLivePublicListingById(listingId);
    if (!listing) throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    const results = await this.publicMediaFor(listing);
    return PublicListingMediaResponseSchema.parse({
      results,
      ...(coverPhoto(results) ? { coverPhoto: coverPhoto(results) } : {}),
    });
  }

  async map(input: PublicMapQuery) {
    const listings = await this.withSafeCursor(() => this.listings.listPublicMapListings(input));
    return PublicMapResponseSchema.parse({
      results: listings.map(toPublicMapPointDto),
      appliedFilters: normalizeFilters(input),
    });
  }

  async addFavorite(user: AuthenticatedUser, listingId: string) {
    this.requireSeeker(user);
    const listing = await this.listings.findLivePublicListingById(listingId);
    if (!listing) throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    const favorite = await this.discovery.addFavorite(user.id, listing.id);
    const media = await this.publicMediaFor(listing);
    return { favorite: toFavoriteDto(favorite, toPublicListingDto(listing, media, false)) };
  }

  async removeFavorite(user: AuthenticatedUser, listingId: string) {
    this.requireSeeker(user);
    await this.discovery.removeFavorite(user.id, listingId);
    return { removed: true as const };
  }

  async listFavorites(user: AuthenticatedUser, input: { cursor?: string; limit: number }) {
    this.requireSeeker(user);
    try {
      const page = await this.discovery.listFavorites({ userId: user.id, ...input });
      const results = await Promise.all(page.results.map((favorite) => this.favoriteDto(favorite)));
      return {
        results: results.map((favorite) => FavoriteListingDtoSchema.parse(favorite)),
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
      };
    } catch (error) {
      if (error instanceof InvalidDiscoveryCursorError) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Cursor is invalid');
      }
      throw error;
    }
  }

  async createSavedSearch(user: AuthenticatedUser, input: SavedSearchCreateRequest) {
    this.requireSeeker(user);
    const result = await this.discovery.createSavedSearch({
      userId: user.id,
      name: input.name,
      filters: normalizeFilters(input.filters),
      limit: savedSearchLimit,
    });
    if (!result.ok) {
      throw new AppError(400, 'VALIDATION_FAILED', 'Saved search limit reached', {
        limit: savedSearchLimit,
      });
    }
    return { savedSearch: SavedSearchDtoSchema.parse(toSavedSearchDto(result.savedSearch)) };
  }

  async listSavedSearches(user: AuthenticatedUser) {
    this.requireSeeker(user);
    const results = await this.discovery.listSavedSearches(user.id);
    return SavedSearchListResponseSchema.parse({
      results: results.map(toSavedSearchDto),
      limit: savedSearchLimit,
    });
  }

  async updateSavedSearch(user: AuthenticatedUser, id: string, input: SavedSearchPatchRequest) {
    this.requireSeeker(user);
    const result = await this.discovery.updateSavedSearch({
      userId: user.id,
      id,
      expectedVersion: input.expectedVersion,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.filters !== undefined ? { filters: normalizeFilters(input.filters) } : {}),
    });
    if (!result.ok) {
      if (result.reason === 'version_conflict') {
        throw new AppError(409, 'VERSION_CONFLICT', 'Saved search has changed', {
          expectedVersion: result.currentVersion,
          receivedVersion: input.expectedVersion,
        });
      }
      throw new AppError(404, 'NOT_FOUND', 'Saved search was not found');
    }
    return { savedSearch: SavedSearchDtoSchema.parse(toSavedSearchDto(result.savedSearch)) };
  }

  async deleteSavedSearch(user: AuthenticatedUser, id: string) {
    this.requireSeeker(user);
    await this.discovery.deleteSavedSearch(user.id, id);
    return { removed: true as const };
  }

  private async listPublic(input: PublicListingQuery) {
    const page = await this.withSafeCursor(() => this.listings.listPublicListings(input));
    const results = await Promise.all(
      page.results.map(async (listing) =>
        toPublicListingDto(listing, await this.publicMediaFor(listing), false),
      ),
    );
    return PublicListingListResponseSchema.parse({
      results,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
      appliedFilters: normalizeFilters(input),
    });
  }

  private async favoriteDto(favorite: StoredFavorite) {
    const listing = await this.listings.findLivePublicListingById(favorite.listingId);
    if (!listing) return toFavoriteDto(favorite, null);
    const media = await this.publicMediaFor(listing);
    return toFavoriteDto(favorite, toPublicListingDto(listing, media, false));
  }

  private async publicMediaFor(listing: StoredListing): Promise<PublicMediaDto[]> {
    const media = await this.media.listActiveForListing(listing.id, listing.ownerId);
    return media
      .filter((asset) => asset.status === 'ready')
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime())
      .map((asset) => toPublicMediaDto(asset, this.mediaProvider));
  }

  private async withSafeCursor<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (error instanceof InvalidPublicListingCursorError) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Cursor is invalid');
      }
      throw error;
    }
  }

  private requireSeeker(user: AuthenticatedUser) {
    if (user.activeRole !== 'seeker' || !user.roles.includes('seeker')) {
      throw new AppError(403, 'FORBIDDEN', 'Switch to seeker mode before using this feature');
    }
  }
}

export const toPublicListingDto = (
  listing: StoredListing,
  media: PublicMediaDto[],
  includeAllMedia: boolean,
  safetyWarning?: string,
): PublicListingDto => {
  const draft = listing.draft;
  const address = draft.location?.address;
  const cover = coverPhoto(media);
  const dto: PublicListingDto = {
    id: listing.id,
    category: listing.category,
    status: 'live',
    ...(draft.title ? { title: draft.title } : {}),
    ...(draft.description ? { description: redactContactText(draft.description) } : {}),
    location: {
      ...(address?.city ? { city: address.city } : {}),
      ...(address?.locality ? { locality: address.locality } : {}),
      ...(address?.state ? { state: address.state } : {}),
      ...(draft.location?.publicLocationLabel
        ? { publicLocationLabel: draft.location.publicLocationLabel }
        : {}),
      ...(draft.location?.approximateGeo
        ? {
            approximateGeo: {
              latitude: draft.location.approximateGeo.latitude,
              longitude: draft.location.approximateGeo.longitude,
            },
          }
        : {}),
    },
    cost: toPublicCostDto(draft.cost),
    amenities: draft.amenities ?? [],
    details: toPublicDetailsDto(draft.details),
    policies: toPublicPoliciesDto(draft.policies),
    publisherType: listing.publisherRole === 'pg_manager' ? 'pg_manager' : 'owner',
    zeroBrokerage: draft.zeroBrokerageClaimed === true,
    zeroBrokerageLabel:
      draft.zeroBrokerageClaimed === true ? 'Zero brokerage' : 'Brokerage not claimed',
    ...(listing.freshness?.lastConfirmedAt
      ? { availabilityLastConfirmedAt: listing.freshness.lastConfirmedAt.toISOString() }
      : {}),
    ...(publicFreshnessStatus(listing) ? { freshnessStatus: publicFreshnessStatus(listing) } : {}),
    ...(includeAllMedia ? { media } : {}),
    ...(safetyWarning ? { safetyWarning } : {}),
    ...(cover ? { coverPhoto: cover } : {}),
    ...(listing.liveAt ? { liveAt: listing.liveAt.toISOString() } : {}),
    version: listing.version,
    updatedAt: listing.updatedAt.toISOString(),
  };
  return PublicListingDtoSchema.parse(dto);
};

const toPublicCostDto = (cost: StoredListing['draft']['cost']): PublicCostDto => ({
  ...(cost?.baseRentRupees !== undefined ? { baseRentRupees: cost.baseRentRupees } : {}),
  ...(cost?.depositRupees !== undefined ? { depositRupees: cost.depositRupees } : {}),
  ...(cost?.maintenanceRupees !== undefined ? { maintenanceRupees: cost.maintenanceRupees } : {}),
  ...(cost?.mealChargeRupees !== undefined ? { mealChargeRupees: cost.mealChargeRupees } : {}),
  ...(cost?.electricityMethod !== undefined ? { electricityMethod: cost.electricityMethod } : {}),
  ...(cost?.electricityFixedRupees !== undefined
    ? { electricityFixedRupees: cost.electricityFixedRupees }
    : {}),
  ...(cost?.waterRupees !== undefined ? { waterRupees: cost.waterRupees } : {}),
  ...(cost?.wifiRupees !== undefined ? { wifiRupees: cost.wifiRupees } : {}),
  ...(cost?.otherRecurringCharges !== undefined
    ? { otherRecurringCharges: cost.otherRecurringCharges }
    : {}),
  currency: 'INR',
});

const toPublicDetailsDto = (
  details: StoredListing['draft']['details'],
): PublicListingDetailsDto => ({
  ...(details?.furnishing !== undefined ? { furnishing: details.furnishing } : {}),
  ...(details?.availabilityDate !== undefined
    ? { availabilityDate: details.availabilityDate }
    : {}),
  ...(details?.minimumStayMonths !== undefined
    ? { minimumStayMonths: details.minimumStayMonths }
    : {}),
  ...(details?.noticePeriodDays !== undefined
    ? { noticePeriodDays: details.noticePeriodDays }
    : {}),
  ...(details?.lockInMonths !== undefined ? { lockInMonths: details.lockInMonths } : {}),
  ...(details?.roomType !== undefined ? { roomType: details.roomType } : {}),
  ...(details?.sharingCount !== undefined ? { sharingCount: details.sharingCount } : {}),
  ...(details?.totalBeds !== undefined ? { totalBeds: details.totalBeds } : {}),
  ...(details?.availableBeds !== undefined ? { availableBeds: details.availableBeds } : {}),
  ...(details?.roomAvailable !== undefined ? { roomAvailable: details.roomAvailable } : {}),
  ...(details?.bedAvailable !== undefined ? { bedAvailable: details.bedAvailable } : {}),
  ...(details?.unitAvailable !== undefined ? { unitAvailable: details.unitAvailable } : {}),
  ...(details?.bhk !== undefined ? { bhk: details.bhk } : {}),
  ...(details?.roomCount !== undefined ? { roomCount: details.roomCount } : {}),
  ...(details?.bathroomCount !== undefined ? { bathroomCount: details.bathroomCount } : {}),
  ...(details?.sizeSqFt !== undefined ? { sizeSqFt: details.sizeSqFt } : {}),
  ...(details?.floor !== undefined ? { floor: details.floor } : {}),
  ...(details?.totalFloors !== undefined ? { totalFloors: details.totalFloors } : {}),
  ...(details?.floorsInHouse !== undefined ? { floorsInHouse: details.floorsInHouse } : {}),
});

const toPublicPoliciesDto = (
  policies: StoredListing['draft']['policies'],
): PublicListingPoliciesDto => ({
  ...(policies?.genderPolicy !== undefined ? { genderPolicy: policies.genderPolicy } : {}),
  ...(policies?.tenantPreference !== undefined
    ? { tenantPreference: policies.tenantPreference }
    : {}),
  ...(policies?.familyBachelorPreference !== undefined
    ? { familyBachelorPreference: policies.familyBachelorPreference }
    : {}),
  ...(policies?.meals !== undefined ? { meals: policies.meals } : {}),
  ...(policies?.cooking !== undefined ? { cooking: policies.cooking } : {}),
  ...(policies?.smoking !== undefined ? { smoking: policies.smoking } : {}),
  ...(policies?.pets !== undefined ? { pets: policies.pets } : {}),
  ...(policies?.curfew !== undefined ? { curfew: policies.curfew } : {}),
  ...(policies?.visitorPolicy !== undefined ? { visitorPolicy: policies.visitorPolicy } : {}),
  ...(policies?.bathroomAccess !== undefined ? { bathroomAccess: policies.bathroomAccess } : {}),
  ...(policies?.kitchenSetup !== undefined ? { kitchenSetup: policies.kitchenSetup } : {}),
  ...(policies?.utilityChargingMethod !== undefined
    ? { utilityChargingMethod: policies.utilityChargingMethod }
    : {}),
  ...(policies?.parking !== undefined ? { parking: policies.parking } : {}),
  ...(policies?.houseRules !== undefined ? { houseRules: policies.houseRules } : {}),
});

const toPublicMapPointDto = (listing: StoredListing): PublicMapPointDto => {
  const dto: PublicMapPointDto = {
    listingId: listing.id,
    category: listing.category,
    ...(listing.draft.title ? { title: listing.draft.title } : {}),
    location: {
      ...(listing.draft.location?.address?.city
        ? { city: listing.draft.location.address.city }
        : {}),
      ...(listing.draft.location?.address?.locality
        ? { locality: listing.draft.location.address.locality }
        : {}),
      ...(listing.draft.location?.address?.state
        ? { state: listing.draft.location.address.state }
        : {}),
      ...(listing.draft.location?.publicLocationLabel
        ? { publicLocationLabel: listing.draft.location.publicLocationLabel }
        : {}),
      approximateGeo: {
        latitude: listing.draft.location!.approximateGeo!.latitude,
        longitude: listing.draft.location!.approximateGeo!.longitude,
      },
    },
    ...(listing.draft.cost?.baseRentRupees !== undefined
      ? { rentRupees: listing.draft.cost.baseRentRupees }
      : {}),
    publisherType: listing.publisherRole === 'pg_manager' ? 'pg_manager' : 'owner',
    zeroBrokerage: listing.draft.zeroBrokerageClaimed === true,
    updatedAt: listing.updatedAt.toISOString(),
  };
  return PublicMapPointDtoSchema.parse(dto);
};

const toPublicMediaDto = (asset: StoredMediaAsset, mediaProvider: MediaProvider): PublicMediaDto =>
  PublicMediaDtoSchema.parse({
    id: asset.id,
    ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
    sortOrder: asset.sortOrder,
    urls: mediaProvider.buildDeliveryUrls(asset.publicId),
    width: asset.width,
    height: asset.height,
  });

const toFavoriteDto = (favorite: StoredFavorite, listing: PublicListingDto | null) => ({
  id: favorite.id,
  listingId: favorite.listingId,
  listing,
  hidden: listing === null,
  ...(listing === null ? { hiddenReason: 'not_live' as const } : {}),
  createdAt: favorite.createdAt.toISOString(),
});

const coverPhoto = (media: PublicMediaDto[]) =>
  media.find((asset) => asset.guidedLabel === 'cover') ?? media[0];

const publicFreshnessStatus = (listing: StoredListing): PublicListingDto['freshnessStatus'] => {
  if (listing.freshness?.staleSuppressedAt) return 'stale_suppressed';
  if (
    listing.freshness?.nextConfirmationDueAt &&
    listing.freshness.nextConfirmationDueAt.getTime() <= Date.now()
  ) {
    return 'confirmation_due';
  }
  return listing.freshness?.lastConfirmedAt ? 'fresh' : undefined;
};

const normalizeFilters = (filters: PublicListingFilters): PublicListingFilters => {
  const {
    sort,
    cursor,
    limit,
    north,
    south,
    east,
    west,
    latitude,
    longitude,
    radiusKm,
    ...publicFilters
  } = filters as PublicListingFilters & Record<string, unknown>;
  void sort;
  void cursor;
  void limit;
  void north;
  void south;
  void east;
  void west;
  void latitude;
  void longitude;
  void radiusKm;
  return {
    ...publicFilters,
    ...(publicFilters.amenities
      ? { amenities: uniqueSorted(publicFilters.amenities.map((value) => value.trim())) }
      : {}),
    ...(publicFilters.tenantPreference
      ? {
          tenantPreference: uniqueSorted(
            publicFilters.tenantPreference.map((value) => value.trim()),
          ),
        }
      : {}),
  };
};

const uniqueSorted = (values: string[]) =>
  [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));

const redactContactText = (value: string) =>
  value
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[contact hidden]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[contact hidden]');
