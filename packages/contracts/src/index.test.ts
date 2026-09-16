import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  HealthDataSchema,
  ListingDraftCreateRequestSchema,
  PublicListingDtoSchema,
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
