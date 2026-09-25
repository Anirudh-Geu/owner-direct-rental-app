import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  CompleteListingPhotoUploadRequestSchema,
  ErrorCodeSchema,
  HealthDataSchema,
  ListingDraftCreateRequestSchema,
  ListingDraftUpdateRequestSchema,
  OwnerListingDtoSchema,
  OwnerInventoryUnitPatchRequestSchema,
  OwnerDashboardResponseSchema,
  OwnerMediaDtoSchema,
  PublicListingDtoSchema,
  ReorderListingMediaRequestSchema,
  SignedListingPhotoUploadRequestSchema,
  UserRoleSchema,
  getMissingListingRequiredFields,
  listingCategories,
  listingRequiredFieldMatrices,
} from './index.js';

describe('shared contracts', () => {
  it('validates health and roles', () => {
    expect(HealthDataSchema.parse({ status: 'ok', version: '1' }).status).toBe('ok');
    expect(UserRoleSchema.safeParse('broker').success).toBe(false);
  });

  it('rejects malformed errors', () => {
    expect(ApiErrorSchema.safeParse({ ok: false, error: { code: 'NOPE' } }).success).toBe(false);
  });
});

describe('Phase 5 owner operations contracts', () => {
  it('requires optimistic versions for inventory updates and keeps dashboard DTOs private', () => {
    expect(OwnerInventoryUnitPatchRequestSchema.safeParse({ availableBeds: 2 }).success).toBe(
      false,
    );
    expect(
      OwnerInventoryUnitPatchRequestSchema.safeParse({ expectedVersion: 1, availableBeds: 2 })
        .success,
    ).toBe(true);

    const parsed = OwnerDashboardResponseSchema.safeParse({
      totals: { live: 1, paused: 0, occupied: 0, expired: 0, needsAttention: 0 },
      metrics: {
        activeListings: 1,
        totalViews: 0,
        totalFavorites: 0,
        contactRequests: 0,
        visitRequests: 0,
      },
      listings: [
        {
          id: 'listing-1',
          ownerId: 'owner-1',
          category: 'flat',
          publisherRole: 'property_owner',
          status: 'live',
          draft: { title: 'Safe public title' },
          missingRequiredFields: [],
          version: 2,
          freshness: { lastConfirmedAt: '2026-09-24T00:00:00.000Z' },
          createdAt: '2026-09-23T00:00:00.000Z',
          updatedAt: '2026-09-24T00:00:00.000Z',
          addressLine1: 'private',
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });
});

describe('Phase 3B media contracts', () => {
  it('includes a machine-readable media configuration error code', () => {
    expect(ErrorCodeSchema.parse('MEDIA_CONFIGURATION_ERROR')).toBe('MEDIA_CONFIGURATION_ERROR');
  });

  it('accepts only approved photo upload requests', () => {
    expect(
      SignedListingPhotoUploadRequestSchema.safeParse({
        fileName: 'room.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
        guidedLabel: 'room',
      }).success,
    ).toBe(true);
    expect(
      SignedListingPhotoUploadRequestSchema.safeParse({
        fileName: 'proof.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }).success,
    ).toBe(false);
    expect(
      SignedListingPhotoUploadRequestSchema.safeParse({
        fileName: 'vector.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 1024,
      }).success,
    ).toBe(false);
    expect(
      SignedListingPhotoUploadRequestSchema.safeParse({
        fileName: 'walkthrough.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
      }).success,
    ).toBe(false);
  });

  it('requires positive media metadata and unique reorder IDs', () => {
    expect(
      CompleteListingPhotoUploadRequestSchema.safeParse({
        publicId: 'folder/listing/photo',
        version: 1,
        signature: 'a'.repeat(40),
        signedUploadTimestamp: 1,
        signedUploadSignature: 'b'.repeat(40),
        resourceType: 'image',
        format: 'jpg',
        mimeType: 'image/jpeg',
        bytes: 100,
        width: 1,
        height: 1,
      }).success,
    ).toBe(true);
    expect(
      CompleteListingPhotoUploadRequestSchema.safeParse({
        publicId: 'folder/listing/photo',
        version: 1,
        signature: 'a'.repeat(40),
        signedUploadTimestamp: 1,
        signedUploadSignature: 'b'.repeat(40),
        resourceType: 'image',
        format: 'jpg',
        mimeType: 'image/jpeg',
        bytes: 100,
        width: 0,
        height: 1,
      }).success,
    ).toBe(false);
    expect(
      ReorderListingMediaRequestSchema.safeParse({
        version: 1,
        orderedMediaIds: ['m1', 'm1'],
      }).success,
    ).toBe(false);
  });

  it('keeps owner media DTOs free of provider secrets and private metadata', () => {
    const parsed = OwnerMediaDtoSchema.safeParse({
      id: 'media-1',
      listingId: 'listing-1',
      guidedLabel: 'common_area',
      sortOrder: 0,
      status: 'ready',
      mimeType: 'image/webp',
      format: 'webp',
      bytes: 100,
      width: 100,
      height: 100,
      urls: { thumbnail: 'https://example.invalid/t', display: 'https://example.invalid/d' },
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      providerAssetId: 'secret-provider-field',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('Phase 3A listing contracts', () => {
  it('defines required-field matrices for all approved categories', () => {
    expect(Object.keys(listingRequiredFieldMatrices).sort()).toEqual([...listingCategories].sort());
    for (const category of listingCategories) {
      const matrix = listingRequiredFieldMatrices[category];
      expect(matrix.status).toBe('active');
      expect(matrix.fields.map((field) => field.key)).toContain('zeroBrokerageClaimed');
      expect(matrix.fields.map((field) => field.key).join(' ')).not.toMatch(
        /aadhaar|registry|document|lease|tax|bill|ownership/i,
      );
    }
  });

  it('reports structured missing fields without rejecting private draft autosave', () => {
    const draft = ListingDraftCreateRequestSchema.parse({ category: 'pg_hostel_bed' });
    const missing = getMissingListingRequiredFields({ category: draft.category });
    expect(missing).toEqual(
      expect.arrayContaining([{ key: 'title', labelKey: 'listing.required.title' }]),
    );
    expect(missing).toEqual(
      expect.arrayContaining([
        { key: 'publisherDeclaration', labelKey: 'listing.required.publisherDeclaration' },
      ]),
    );
  });

  it('allows owner draft DTOs to omit later-step fields', () => {
    const parsed = OwnerListingDtoSchema.parse({
      id: 'listing-1',
      ownerId: 'owner-1',
      category: 'flat',
      publisherRole: 'property_owner',
      status: 'draft',
      draft: {},
      missingRequiredFields: [{ key: 'title', labelKey: 'listing.required.title' }],
      version: 1,
      createdAt: new Date('2026-09-23T00:00:00.000Z').toISOString(),
      updatedAt: new Date('2026-09-23T00:00:00.000Z').toISOString(),
    });

    expect(parsed.draft).toEqual({});
    expect(parsed.draft.title).toBeUndefined();
  });

  it('rejects impossible listing availability dates', () => {
    expect(
      ListingDraftUpdateRequestSchema.safeParse({
        version: 1,
        details: { availabilityDate: '2026-02-30T00:00:00.000Z' },
      }).success,
    ).toBe(false);
    expect(
      ListingDraftUpdateRequestSchema.safeParse({
        version: 1,
        details: { availabilityDate: '2026-02-28T00:00:00.000Z' },
      }).success,
    ).toBe(true);
  });

  it('keeps private address out of public DTOs', () => {
    const parsed = PublicListingDtoSchema.safeParse({
      id: 'listing-1',
      category: 'flat',
      status: 'live',
      title: 'Quiet flat',
      location: {
        city: 'Dehradun',
        locality: 'Prem Nagar',
        publicLocationLabel: 'Near UPES',
        address: { addressLine1: 'Private' },
      },
      cost: { baseRentRupees: 15000, depositRupees: 15000, currency: 'INR' },
      trustSignals: {
        selfDeclaredPublisherRole: 'property_owner',
        phoneVerified: false,
        zeroBrokerageClaimed: true,
      },
      version: 1,
      updatedAt: new Date().toISOString(),
    });
    expect(parsed.success).toBe(false);
  });
});
