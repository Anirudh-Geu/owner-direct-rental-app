import type {
  FavoriteListingDto,
  FavoritesListResponse,
  PublicListingDto,
  PublicListingFilters,
  PublicListingListResponse,
  PublicMapPointDto,
  PublicMapResponse,
  SavedSearchCreateRequest,
  SavedSearchDto,
  SavedSearchListResponse,
  SavedSearchPatchRequest,
} from '@rental/contracts';
import { apiFetch } from '../auth/api';

export type DiscoveryFilters = PublicListingFilters & {
  sort?: 'newest' | 'oldest' | 'relevance';
  cursor?: string;
  limit?: number;
};

export const discoverListings = (filters: DiscoveryFilters = {}) =>
  apiFetch<PublicListingListResponse>(`/listings/discover${queryString(filters)}`, {
    method: 'GET',
  });

export const searchListings = (filters: DiscoveryFilters = {}) =>
  apiFetch<PublicListingListResponse>(`/listings/search${queryString(filters)}`, {
    method: 'GET',
  });

export const getPublicListing = (listingId: string) =>
  apiFetch<{ listing: PublicListingDto & { media: NonNullable<PublicListingDto['media']> } }>(
    `/listings/${encodeURIComponent(listingId)}/public`,
    { method: 'GET' },
  ).then((data) => data.listing);

export const getMapListings = (
  filters: PublicListingFilters & {
    north?: number;
    south?: number;
    east?: number;
    west?: number;
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
    limit?: number;
  } = {},
) => {
  const { q, ...mapFilters } = filters;
  void q;
  return apiFetch<PublicMapResponse>(`/listings/map${queryString(mapFilters)}`, {
    method: 'GET',
  }).then((data) => data.results);
};

export const addFavorite = (token: string, listingId: string) =>
  apiFetch<{ favorite: FavoriteListingDto }>(`/me/favorites/${encodeURIComponent(listingId)}`, {
    method: 'POST',
    token,
  }).then((data) => data.favorite);

export const removeFavorite = (token: string, listingId: string) =>
  apiFetch<{ removed: true }>(`/me/favorites/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
    token,
  });

export const listFavorites = (token: string, cursor?: string) =>
  apiFetch<FavoritesListResponse>(`/me/favorites${queryString({ cursor, limit: 20 })}`, {
    method: 'GET',
    token,
  });

export const createSavedSearch = (token: string, input: SavedSearchCreateRequest) =>
  apiFetch<{ savedSearch: SavedSearchDto }>('/me/saved-searches', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.savedSearch);

export const listSavedSearches = (token: string) =>
  apiFetch<SavedSearchListResponse>('/me/saved-searches', {
    method: 'GET',
    token,
  });

export const updateSavedSearch = (token: string, id: string, input: SavedSearchPatchRequest) =>
  apiFetch<{ savedSearch: SavedSearchDto }>(`/me/saved-searches/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.savedSearch);

export const deleteSavedSearch = (token: string, id: string) =>
  apiFetch<{ removed: true }>(`/me/saved-searches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token,
  });

export const rentLabel = (listing: Pick<PublicListingDto, 'cost'>) =>
  listing.cost.baseRentRupees === undefined
    ? 'Rent on request'
    : `₹${listing.cost.baseRentRupees.toLocaleString('en-IN')}/mo`;

export const locationLabel = (listing: Pick<PublicListingDto, 'location'> | PublicMapPointDto) => {
  const location = 'listingId' in listing ? listing.location : listing.location;
  return [location.publicLocationLabel, location.locality, location.city]
    .filter(Boolean)
    .join(', ');
};

const queryString = (input: Record<string, unknown>) => {
  const params = new URLSearchParams();
  Object.entries(input).forEach(([key, value]) => {
    if (isEmptyOptionalQueryValue(key, value)) return;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (!isEmptyOptionalQueryValue(key, item)) params.append(key, String(item));
      });
      return;
    }
    params.set(key, String(value));
  });
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
};

const isEmptyOptionalQueryValue = (key: string, value: unknown) => {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return key === 'category' && trimmed.toLowerCase() === 'all';
};
