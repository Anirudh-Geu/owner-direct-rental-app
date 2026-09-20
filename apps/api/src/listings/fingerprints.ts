import { createHmac } from 'node:crypto';
import type { ListingCategory } from '@rental/contracts';
import type { ListingDraftData, StoredListing } from './repository.js';

export interface ListingFingerprintParts {
  listingId: string;
  ownerId: string;
  category: ListingCategory;
  normalizedAddressHash: string;
  contentFingerprintHash: string;
  unitFingerprintHash: string;
  createdAt: Date;
}

export const fingerprintForListing = (
  listing: Pick<StoredListing, 'id' | 'ownerId' | 'category' | 'draft'>,
  createdAt: Date,
  pepper: string,
): ListingFingerprintParts => ({
  listingId: listing.id,
  ownerId: listing.ownerId,
  category: listing.category,
  normalizedAddressHash: hmacListingFingerprint(
    'address',
    normalizedAddressMaterial(listing.draft),
    pepper,
  ),
  contentFingerprintHash: hmacListingFingerprint(
    'content',
    normalizedContentMaterial(listing.draft),
    pepper,
  ),
  unitFingerprintHash: hmacListingFingerprint(
    'unit',
    normalizedUnitMaterial(listing.category, listing.draft),
    pepper,
  ),
  createdAt,
});

export const hmacListingFingerprint = (
  domain: 'address' | 'content' | 'unit',
  value: string,
  pepper: string,
) =>
  createHmac('sha256', pepper)
    .update(`listing-fingerprint:${domain}\0${value}`)
    .digest('hex');

const normalizedAddressMaterial = (draft: ListingDraftData) =>
  [
    draft.location?.address?.addressLine1,
    draft.location?.address?.addressLine2,
    draft.location?.address?.locality,
    draft.location?.address?.city,
    draft.location?.address?.postalCode,
  ]
    .filter((value): value is string => typeof value === 'string')
    .map(normalizeText)
    .join('|');

const normalizedContentMaterial = (draft: ListingDraftData) =>
  [draft.title, draft.location?.publicLocationLabel, draft.cost?.baseRentRupees]
    .map((value) => normalizeText(String(value ?? '')))
    .join('|');

const normalizedUnitMaterial = (category: ListingCategory, draft: ListingDraftData) =>
  [
    category,
    draft.details?.bhk,
    draft.details?.roomCount,
    draft.details?.floor,
    draft.details?.roomType,
    draft.details?.sharingCount,
    draft.details?.availabilityDate,
  ]
    .map((value) => normalizeText(String(value ?? '')))
    .join('|');

const normalizeText = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
