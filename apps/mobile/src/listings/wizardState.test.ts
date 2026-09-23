import { describe, expect, it, vi } from 'vitest';
import {
  DraftCreateIdempotencyController,
  ListingAutosaveController,
  NavigationAuthorizationController,
  SubmissionController,
  availabilityDateInput,
  canSubmitWithSaveState,
  createInitialDraft,
  createSubmissionBody,
  getWizardMissingFields,
  guardedSubmit,
  hasNoDocumentUploadSurface,
  hasPublisherAccess,
  missingGuidedPhotoLabels,
  ownerFacingSubmissionMessage,
  parseAvailabilityDateInput,
  shouldConfirmNavigation,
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

  it('serializes valid availability date entry for autosave', () => {
    const parsed = parseAvailabilityDateInput('2026-10-01');
    expect(parsed).toEqual({ ok: true, isoDate: '2026-10-01T00:00:00.000Z' });
    expect(availabilityDateInput('2026-10-01T00:00:00.000Z')).toBe('2026-10-01');
  });

  it('rejects availability dates that are not YYYY-MM-DD', () => {
    expect(parseAvailabilityDateInput('2026/10/01')).toEqual({
      ok: false,
      error: 'Enter a valid date in YYYY-MM-DD format',
    });
    expect(parseAvailabilityDateInput('1TT00T0T0T')).toEqual({
      ok: false,
      error: 'Enter a valid date in YYYY-MM-DD format',
    });
  });

  it('rejects impossible availability dates', () => {
    expect(parseAvailabilityDateInput('2026-02-30')).toEqual({
      ok: false,
      error: 'Enter a valid date in YYYY-MM-DD format',
    });
  });

  it('allows correcting an invalid availability date', () => {
    expect(parseAvailabilityDateInput('2026-02-30').ok).toBe(false);
    expect(parseAvailabilityDateInput('2026-02-28')).toEqual({
      ok: true,
      isoDate: '2026-02-28T00:00:00.000Z',
    });
  });

  it('autosaves a valid Step 4 date and leaves the wizard ready to continue to Step 5', async () => {
    const savedPayloads: ListingWizardDraft[] = [];
    const save = vi.fn(async (draft: ListingWizardDraft, version: number) => {
      savedPayloads.push(draft);
      return { draft, version: version + 1 };
    });
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 1 },
      save,
      { debounceMs: 0 },
    );
    const parsed = parseAvailabilityDateInput('2026-10-01');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('Expected test date to be valid');

    controller.edit({
      ...controller.draft,
      details: { ...controller.draft.details, availabilityDate: parsed.isoDate },
    });
    await controller.flush();

    expect(save).toHaveBeenCalledTimes(1);
    expect(savedPayloads[0]?.details?.availabilityDate).toBe('2026-10-01T00:00:00.000Z');
    expect(controller.state).toBe('saved');
    expect(canSubmitWithSaveState(controller.state)).toBe(true);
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

  it('does not overwrite queued edits when an in-flight save returns', async () => {
    let release: (() => void) | undefined;
    const save = vi.fn(
      (draft: ListingWizardDraft, version: number) => {
        if (save.mock.calls.length === 1) {
          return new Promise<{ draft: ListingWizardDraft; version: number }>((resolve) => {
            release = () => resolve({ draft: { ...draft, title: 'Server First' }, version: version + 1 });
          });
        }
        return Promise.resolve({ draft: { ...draft, title: `${draft.title} saved` }, version: version + 1 });
      },
    );
    const appliedDrafts: { draft: ListingWizardDraft; apply: boolean; version: number }[] = [];
    const controller = new ListingAutosaveController(
      { draft: createInitialDraft('flat'), version: 1 },
      save,
      {
        debounceMs: 0,
        onAuthoritative: (result, context) =>
          appliedDrafts.push({
            draft: result.draft,
            apply: context.applyToLocalDraft,
            version: result.version,
          }),
      },
    );

    controller.edit({ ...controller.draft, title: 'First' });
    const flush = controller.flush();
    const queuedDraft = { ...controller.draft, title: 'Queued' };
    controller.edit(queuedDraft);
    release?.();
    await flush;

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(2, expect.objectContaining({ title: 'Queued' }), 2);
    expect(controller.version).toBe(3);
    expect(controller.draft.title).toBe('Queued saved');
    expect(appliedDrafts).toEqual([
      { draft: expect.objectContaining({ title: 'Server First' }), apply: false, version: 2 },
      { draft: expect.objectContaining({ title: 'Queued saved' }), apply: true, version: 3 },
    ]);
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

  it('submits with the authoritative post-flush version', async () => {
    const save = vi.fn(async (draft: ListingWizardDraft, version: number) => ({
      draft,
      version: version + 1,
    }));
    const autosave = new ListingAutosaveController(
      { draft: completeFlatDraft(), version: 5 },
      save,
      { debounceMs: 0 },
    );
    autosave.edit({ ...autosave.draft, title: 'Fresh before submit' });
    const submit = vi.fn(async () => 'submitted');

    await expect(
      guardedSubmit({
        autosave,
        acceptance: { declarationAccepted: true, termsAccepted: true },
        controller: new SubmissionController<string>(),
        submit,
      }),
    ).resolves.toBe('submitted');

    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ version: 6 }));
  });

  it('blocks submission while save state needs recovery', async () => {
    for (const state of ['retry', 'conflict', 'dirty', 'saving'] as const) {
      expect(canSubmitWithSaveState(state)).toBe(false);
    }
    expect(canSubmitWithSaveState('saved')).toBe(true);
  });

  it('proves guarded screen submit action runs once for rapid taps', async () => {
    let release: (() => void) | undefined;
    const submit = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('submitted');
        }),
    );
    const autosave = new ListingAutosaveController(
      { draft: completeFlatDraft(), version: 7 },
      async (draft, version) => ({ draft, version }),
      { debounceMs: 0 },
    );
    const controller = new SubmissionController<string>();
    const input = {
      autosave,
      acceptance: { declarationAccepted: true, termsAccepted: true },
      controller,
      submit,
    };

    const first = guardedSubmit(input);
    const second = guardedSubmit(input);
    await Promise.resolve();
    await Promise.resolve();
    release?.();

    await expect(first).resolves.toBe('submitted');
    await expect(second).resolves.toBe('submitted');
    expect(submit).toHaveBeenCalledTimes(1);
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

describe('Phase 3D recovery and navigation helpers', () => {
  it('retries a failed save and reports the recovered state', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ draft: completeFlatDraft(), version: 2 });
    const states: string[] = [];
    const controller = new ListingAutosaveController(
      { draft: completeFlatDraft(), version: 1 },
      save,
      { debounceMs: 0, onChange: (state) => states.push(state) },
    );

    controller.edit({ ...controller.draft, title: 'Retry recovery' });
    await controller.flush();
    expect(controller.state).toBe('retry');
    controller.retry();
    await controller.flush();

    expect(controller.state).toBe('saved');
    expect(states).toEqual(expect.arrayContaining(['retry', 'dirty', 'saving', 'saved']));
  });

  it('deliberately reloads authoritative draft after conflict', () => {
    const local = { ...completeFlatDraft(), title: 'Unsaved local edit' };
    const server = { ...completeFlatDraft(), title: 'Server draft' };
    const applied: { title: string | undefined; apply: boolean }[] = [];
    const controller = new ListingAutosaveController(
      { draft: completeFlatDraft(), version: 4 },
      async () => {
        throw { code: 'VERSION_CONFLICT' };
      },
      {
        debounceMs: 0,
        onAuthoritative: (result, context) =>
          applied.push({ title: result.draft.title, apply: context.applyToLocalDraft }),
      },
    );

    controller.edit(local);
    controller.replaceAuthoritative({ draft: server, version: 6 });

    expect(controller.draft.title).toBe('Server draft');
    expect(controller.savedDraft.title).toBe('Server draft');
    expect(controller.version).toBe(6);
    expect(applied).toEqual([{ title: 'Server draft', apply: true }]);
  });

  it('confirms navigation only when edits may be lost or unresolved', () => {
    expect(shouldConfirmNavigation('idle')).toBe(false);
    expect(shouldConfirmNavigation('saved')).toBe(false);
    expect(shouldConfirmNavigation('dirty')).toBe(true);
    expect(shouldConfirmNavigation('saving')).toBe(true);
    expect(shouldConfirmNavigation('retry')).toBe(true);
    expect(shouldConfirmNavigation('conflict')).toBe(true);
  });

  it('authorizes exactly one already-confirmed navigation attempt', () => {
    const controller = new NavigationAuthorizationController(
      () => 1 as unknown as ReturnType<typeof setTimeout>,
      vi.fn(),
    );

    expect(controller.consumeAuthorizedAttempt()).toBe(false);
    controller.authorizeNextAttempt();

    expect(controller.consumeAuthorizedAttempt()).toBe(true);
    expect(controller.consumeAuthorizedAttempt()).toBe(false);
  });

  it('resets confirmed navigation authorization when no navigation event consumes it', () => {
    let resetAuthorization = () => {};
    const controller = new NavigationAuthorizationController(
      (callback) => {
        resetAuthorization = callback;
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      vi.fn(),
    );

    controller.authorizeNextAttempt();
    resetAuthorization();

    expect(controller.consumeAuthorizedAttempt()).toBe(false);
  });

  it('keeps a create-draft idempotency key across uncertain retries', () => {
    let count = 0;
    const controller = new DraftCreateIdempotencyController(() => `create-key-${++count}`);

    const first = controller.current();
    const retry = controller.current();
    controller.resolve();
    const nextDraft = controller.current();

    expect(retry).toBe(first);
    expect(nextDraft).toBe('create-key-2');
  });
});
