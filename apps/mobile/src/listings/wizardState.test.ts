import { describe, expect, it, vi } from 'vitest';
import {
  ListingAutosaveController,
  SubmissionController,
  createInitialDraft,
  createSubmissionBody,
  getWizardMissingFields,
  hasNoDocumentUploadSurface,
  hasPublisherAccess,
  missingGuidedPhotoLabels,
  ownerFacingSubmissionMessage,
  toUpdateRequest,
  visibleDetailFieldsForCategory,
  type ListingWizardDraft,
} from './wizardState';

const completeFlatDraft = (): ListingWizardDraft => ({
  ...createInitialDraft('flat'),
  title: 'Two bedroom flat',
  location: {
    address: {
      addressLine1: 'Private lane 4',
      locality: 'Prem Nagar',
      city: 'Dehradun',
    },
    publicLocationLabel: 'Near UPES',
    publicLocationMode: 'near_landmark',
  },
  cost: {
    baseRentRupees: 16000,
    depositRupees: 16000,
    maintenanceRupees: 0,
    mealChargeRupees: 0,
    electricityMethod: 'metered',
    waterRupees: 0,
    wifiRupees: 0,
  },
  details: {
    availabilityDate: '2026-10-01T00:00:00.000Z',
    minimumStayMonths: 0,
    noticePeriodDays: 30,
    furnishing: 'semi_furnished',
    floor: 2,
    sizeSqFt: 900,
    bhk: 2,
    bathroomCount: 2,
  },
  policies: {
    tenantPreference: ['students'],
    houseRules: ['No brokerage'],
    familyBachelorPreference: 'family_or_bachelors',
    parking: 'two_wheeler',
  },
  amenities: ['wifi', 'laundry'],
  zeroBrokerageClaimed: true,
});

describe('Phase 3D wizard access and field progress', () => {
  it('allows active owners and PG managers but rejects seekers', () => {
    expect(hasPublisherAccess(['owner'], 'owner')).toBe(true);
    expect(hasPublisherAccess(['pg_manager'], 'pg_manager')).toBe(true);
    expect(hasPublisherAccess(['seeker'], 'seeker')).toBe(false);
    expect(hasPublisherAccess(['owner'], 'seeker')).toBe(false);
  });

  it('shows category-specific detail fields', () => {
    expect(visibleDetailFieldsForCategory('flat')).toContain('details.bhk');
    expect(visibleDetailFieldsForCategory('flat')).not.toContain('details.totalBeds');
    expect(visibleDetailFieldsForCategory('pg_hostel_bed')).toContain('details.totalBeds');
  });

  it('reports required field and guided-photo progress', () => {
    const draft = completeFlatDraft();
    const missingWithoutAcceptance = getWizardMissingFields(draft, [], {
      declarationAccepted: false,
      termsAccepted: false,
    }).map((field) => field.key);
    expect(missingWithoutAcceptance).toEqual(
      expect.arrayContaining([
        'publisherDeclaration',
        'termsAcceptance',
        'photos.requiredGuidedSet',
      ]),
    );

    const media = [
      { guidedLabel: 'cover' },
      { guidedLabel: 'room' },
      { guidedLabel: 'bathroom' },
      { guidedLabel: 'exterior' },
      { guidedLabel: 'common_area' },
    ] as const;
    expect(missingGuidedPhotoLabels(media)).toEqual([]);
    expect(
      getWizardMissingFields(draft, media, {
        declarationAccepted: true,
        termsAccepted: true,
      }),
    ).toEqual([]);
  });

  it('does not expose property-proof or document upload labels', () => {
    expect(hasNoDocumentUploadSurface()).toBe(true);
  });

  it('omits empty optional form values before autosave', () => {
    const request = toUpdateRequest(
      {
        ...createInitialDraft('flat'),
        title: '',
        location: { address: { addressLine1: '', city: 'Dehradun' } },
      },
      3,
    );
    expect(request.version).toBe(3);
    expect(JSON.stringify(request)).not.toContain('addressLine1');
    expect(JSON.stringify(request)).not.toContain('""');
  });
});

describe('Phase 3D autosave behavior', () => {
  it('debounces and coalesces edits while advancing only from server versions', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (draft: ListingWizardDraft, version: number) => ({
      draft,
      version: version + 1,
    }));
    const states: string[] = [];
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 1 },
      save,
      { debounceMs: 50, onChange: (state) => states.push(state) },
    );

    controller.edit({ ...controller.draft, title: 'First' });
    controller.edit({ ...controller.draft, title: 'Second' });
    await vi.advanceTimersByTimeAsync(49);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await controller.flush();

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: 'Second' }), 1);
    expect(controller.version).toBe(2);
    expect(states).toContain('saved');
    vi.useRealTimers();
  });

  it('saves queued edits after an in-flight save finishes', async () => {
    let release: (() => void) | undefined;
    const save = vi.fn(
      (draft: ListingWizardDraft, version: number) => {
        if (save.mock.calls.length === 1) {
          return new Promise<{ draft: ListingWizardDraft; version: number }>((resolve) => {
            release = () => resolve({ draft, version: version + 1 });
          });
        }
        return Promise.resolve({ draft, version: version + 1 });
      },
    );
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 1 },
      save,
      { debounceMs: 0 },
    );

    controller.edit({ ...controller.draft, title: 'First' });
    const flush = controller.flush();
    controller.edit({ ...controller.draft, title: 'Queued' });
    release?.();
    await flush;

    expect(save).toHaveBeenCalledTimes(2);
    expect(controller.version).toBe(3);
  });

  it('enters conflict state without silently overwriting server data', async () => {
    const save = vi.fn(async () => {
      throw { code: 'VERSION_CONFLICT' };
    });
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 4 },
      save,
      { debounceMs: 0 },
    );

    controller.edit({ ...controller.draft, title: 'Stale edit' });
    await controller.flush();

    expect(controller.state).toBe('conflict');
    expect(controller.version).toBe(4);
  });

  it('keeps failed saves retryable', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ draft: createInitialDraft('flat'), version: 2 });
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 1 },
      save,
      { debounceMs: 0 },
    );

    controller.edit({ ...controller.draft, title: 'Retry me' });
    await controller.flush();
    expect(controller.state).toBe('retry');
    controller.retry();
    await controller.flush();
    expect(controller.version).toBe(2);
  });
});

describe('Phase 3D submission helpers', () => {
  it('requires declaration and terms before creating a submission body', () => {
    expect(createSubmissionBody(2, { declarationAccepted: true, termsAccepted: false })).toBeNull();
    expect(createSubmissionBody(2, { declarationAccepted: true, termsAccepted: true })).toMatchObject({
      version: 2,
      declarationAccepted: true,
      termsAccepted: true,
    });
  });

  it('prevents duplicate submit actions while a request is pending', async () => {
    let release: (() => void) | undefined;
    const action = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('live');
        }),
    );
    const controller = new SubmissionController<string>();
    const first = controller.submit(action);
    const second = controller.submit(action);
    release?.();
    await expect(first).resolves.toBe('live');
    await expect(second).resolves.toBe('live');
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('returns safe owner-facing messages for live, manual review, and draft validation', () => {
    const draft = completeFlatDraft();
    expect(
      ownerFacingSubmissionMessage(
        { status: 'live', manualReviewRequired: false, messages: [] },
        draft,
      ),
    ).not.toContain('Private lane 4');
    expect(
      ownerFacingSubmissionMessage(
        { status: 'manual_review', manualReviewRequired: true, messages: [] },
        draft,
      ),
    ).toContain('manual review');
    expect(
      ownerFacingSubmissionMessage(
        {
          status: 'draft',
          manualReviewRequired: false,
          messages: ['Add required photos before submitting.'],
        },
        draft,
      ),
    ).toBe('Add required photos before submitting.');
  });
});
