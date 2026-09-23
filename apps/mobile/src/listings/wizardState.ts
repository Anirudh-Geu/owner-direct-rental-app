import {
  categorySpecificRequiredFieldKeys,
  currentPublisherDeclaration,
  getMissingListingRequiredFields,
  guidedPhotoLabels,
  listingCategories,
  listingCategoryLabels,
  type GuidedPhotoLabel,
  type ListingCategory,
  type ListingDraftUpdateRequest,
  type ListingRequiredFieldSource,
  type MissingField,
  type OwnerListingDto,
  type OwnerMediaDto,
  type PublisherDeclarationAcceptanceRequest,
} from '@rental/contracts';

export const wizardSteps = [
  'type',
  'location',
  'costs',
  'details',
  'amenities',
  'photos',
  'review',
] as const;

export type WizardStep = (typeof wizardSteps)[number];
export type ListingDraftFields = OwnerListingDto['draft'];

export interface ListingWizardDraft extends ListingDraftFields {
  category: ListingCategory;
}

export interface ReviewAcceptanceState {
  declarationAccepted: boolean;
  termsAccepted: boolean;
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'retry' | 'conflict';

export interface AuthoritativeSaveResult {
  draft: ListingWizardDraft;
  version: number;
}

export const requiredGuidedPhotoLabels: GuidedPhotoLabel[] = [
  'cover',
  'room',
  'bathroom',
  'exterior',
];

export const guidedPhotoLabelText: Record<GuidedPhotoLabel, string> = {
  cover: 'Cover',
  room: 'Room',
  bathroom: 'Bathroom',
  exterior: 'Exterior',
  kitchen: 'Kitchen',
  common_area: 'Common area',
  other: 'Other',
};

export const categoryText = Object.fromEntries(
  listingCategories.map((category) => [category, listingCategoryLabels[category].en]),
) as Record<ListingCategory, string>;

export const amenitiesCatalog = [
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'laundry', label: 'Laundry' },
  { key: 'power_backup', label: 'Power backup' },
  { key: 'water_supply', label: 'Water supply' },
  { key: 'security', label: 'Security' },
  { key: 'lift', label: 'Lift' },
] as const;

export const availabilityDateValidationMessage = 'Enter a valid date in YYYY-MM-DD format';

export const createInitialDraft = (category: ListingCategory = 'flat'): ListingWizardDraft => ({
  category,
  location: {
    publicLocationMode: 'near_landmark',
  },
  cost: {},
  details: {},
  policies: {
    tenantPreference: [],
    houseRules: [],
  },
  amenities: [],
  zeroBrokerageClaimed: false,
});

export const draftFromListing = (listing: OwnerListingDto): ListingWizardDraft => ({
  category: listing.category,
  ...listing.draft,
});

export const toUpdateRequest = (
  draft: ListingWizardDraft,
  version: number,
): ListingDraftUpdateRequest =>
  removeEmpty({
    version,
    category: draft.category,
    title: draft.title,
    description: draft.description,
    location: draft.location,
    cost: draft.cost,
    details: draft.details,
    policies: draft.policies,
    amenities: draft.amenities,
    units: draft.units,
    zeroBrokerageClaimed: draft.zeroBrokerageClaimed,
  }) as ListingDraftUpdateRequest;

export const visibleDetailFieldsForCategory = (category: ListingCategory) =>
  categorySpecificRequiredFieldKeys[category].filter((key) => key.startsWith('details.'));

export const hasPublisherAccess = (roles: readonly string[], activeRole: string) =>
  (activeRole === 'owner' || activeRole === 'pg_manager') &&
  (roles.includes('owner') || roles.includes('pg_manager'));

export const missingGuidedPhotoLabels = (media: readonly Pick<OwnerMediaDto, 'guidedLabel'>[]) => {
  const readyLabels = new Set(media.map((item) => item.guidedLabel).filter(Boolean));
  const missing = requiredGuidedPhotoLabels.filter((label) => !readyLabels.has(label));
  if (!readyLabels.has('kitchen') && !readyLabels.has('common_area')) {
    missing.push('kitchen');
  }
  return missing;
};

export const hasNoDocumentUploadSurface = (labels: readonly GuidedPhotoLabel[] = guidedPhotoLabels) =>
  labels.every(
    (label) =>
      !/aadhaar|registry|lease|document|proof|bill|tax|identity|ownership|authorization/i.test(
        label,
      ),
  );

export const getWizardMissingFields = (
  draft: ListingWizardDraft,
  media: readonly Pick<OwnerMediaDto, 'guidedLabel'>[],
  acceptance: ReviewAcceptanceState,
): MissingField[] => {
  const source = removeEmpty({
    ...draft,
    publisherRole: 'property_owner',
    publisherDeclarationAccepted: acceptance.declarationAccepted,
    termsAccepted: acceptance.termsAccepted,
    guidedPhotoLabels: media
      .map((item) => item.guidedLabel)
      .filter((label): label is GuidedPhotoLabel => Boolean(label)),
  }) as ListingRequiredFieldSource;
  const missing = getMissingListingRequiredFields(source);
  const guidedMissing = missingGuidedPhotoLabels(media);
  if (!guidedMissing.length) {
    return missing.filter((field) => field.key !== 'photos.requiredGuidedSet');
  }
  return missing;
};

export const createSubmissionBody = (
  version: number,
  acceptance: ReviewAcceptanceState,
): PublisherDeclarationAcceptanceRequest | null => {
  if (!acceptance.declarationAccepted || !acceptance.termsAccepted) return null;
  return {
    version,
    declarationAccepted: true,
    declarationTextVersion: currentPublisherDeclaration.version,
    termsAccepted: true,
  };
};

export const privateAddressAppearsInSubmissionSuccess = (
  message: string,
  draft: Pick<ListingWizardDraft, 'location'>,
) => {
  const address = draft.location?.address;
  const privateParts = [
    address?.addressLine1,
    address?.addressLine2,
    address?.postalCode,
    address?.landmarkText,
  ].filter((part): part is string => Boolean(part?.trim()));
  return privateParts.some((part) => message.toLowerCase().includes(part.toLowerCase()));
};

export const ownerFacingSubmissionMessage = (
  result: { status: string; manualReviewRequired: boolean; messages: string[] },
  draft: Pick<ListingWizardDraft, 'location'>,
) => {
  const message =
    result.status === 'draft'
      ? result.messages[0] ?? 'Some required details are missing. Your draft was not published.'
      : result.manualReviewRequired
        ? 'Your listing was submitted for manual review. Private address details remain hidden from public listing views.'
        : 'Your listing is live. Private address details remain hidden from public listing views.';
  return privateAddressAppearsInSubmissionSuccess(message, draft) ? 'Listing submitted.' : message;
};

export class SubmissionController<TResult> {
  private pending: Promise<TResult> | null = null;

  get isPending() {
    return Boolean(this.pending);
  }

  submit(action: () => Promise<TResult>) {
    if (this.pending) return this.pending;
    this.pending = action().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
}

export class DraftCreateIdempotencyController {
  private key: string | null = null;

  constructor(private readonly createKey: () => string) {}

  current() {
    this.key ??= this.createKey();
    return this.key;
  }

  resolve() {
    this.key = null;
  }
}

export const shouldConfirmNavigation = (state: SaveState) =>
  state === 'dirty' || state === 'saving' || state === 'retry' || state === 'conflict';

export class NavigationAuthorizationController {
  private authorized = false;
  private resetHandle: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly scheduleReset: (callback: () => void) => ReturnType<typeof setTimeout> = (
      callback,
    ) => setTimeout(callback, 1_500),
    private readonly clearScheduledReset: (handle: ReturnType<typeof setTimeout>) => void = (
      handle,
    ) => clearTimeout(handle),
  ) {}

  authorizeNextAttempt() {
    this.reset();
    this.authorized = true;
    this.resetHandle = this.scheduleReset(() => {
      this.authorized = false;
      this.resetHandle = null;
    });
  }

  consumeAuthorizedAttempt() {
    if (!this.authorized) return false;
    this.reset();
    return true;
  }

  reset() {
    this.authorized = false;
    if (this.resetHandle) {
      this.clearScheduledReset(this.resetHandle);
      this.resetHandle = null;
    }
  }
}

export const canSubmitWithSaveState = (state: SaveState) =>
  state !== 'retry' && state !== 'conflict' && state !== 'saving' && state !== 'dirty';

export const availabilityDateInput = (value?: string) => (value ? value.slice(0, 10) : '');

export const parseAvailabilityDateInput = (
  input: string,
): { ok: true; isoDate: string | undefined } | { ok: false; error: string } => {
  const value = input.trim();
  if (!value) return { ok: true, isoDate: undefined };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { ok: false, error: availabilityDateValidationMessage };
  }
  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const isCalendarDate =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
  if (!isCalendarDate) return { ok: false, error: availabilityDateValidationMessage };
  return { ok: true, isoDate: `${value}T00:00:00.000Z` };
};

export const guardedSubmit = <TResult>(input: {
  autosave: Pick<ListingAutosaveController, 'flush' | 'state' | 'version'>;
  acceptance: ReviewAcceptanceState;
  controller: SubmissionController<TResult>;
  submit: (body: PublisherDeclarationAcceptanceRequest) => Promise<TResult>;
}) =>
  input.controller.submit(async () => {
    await input.autosave.flush();
    if (!canSubmitWithSaveState(input.autosave.state)) {
      throw new Error('Save this draft before submitting.');
    }
    const body = createSubmissionBody(input.autosave.version, input.acceptance);
    if (!body) throw new Error('Accept the declaration and terms before submitting.');
    return input.submit(body);
  });

export class ListingAutosaveController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private dirty = false;
  private localDraft: ListingWizardDraft;
  private authoritativeDraft: ListingWizardDraft;
  private authoritativeVersion: number;
  private localRevision = 0;

  state: SaveState = 'idle';

  constructor(
    initial: { draft: ListingWizardDraft; version: number },
    private readonly save: (
      draft: ListingWizardDraft,
      version: number,
    ) => Promise<AuthoritativeSaveResult>,
    private readonly options: {
      debounceMs: number;
      onChange?: (state: SaveState) => void;
      onAuthoritative?: (
        result: AuthoritativeSaveResult,
        context: { applyToLocalDraft: boolean },
      ) => void;
    },
  ) {
    this.localDraft = initial.draft;
    this.authoritativeDraft = initial.draft;
    this.authoritativeVersion = initial.version;
  }

  get draft() {
    return this.localDraft;
  }

  get savedDraft() {
    return this.authoritativeDraft;
  }

  get version() {
    return this.authoritativeVersion;
  }

  edit(next: ListingWizardDraft) {
    if (this.state === 'conflict') return;
    this.localDraft = next;
    this.localRevision += 1;
    this.dirty = true;
    this.setState('dirty');
    this.schedule();
  }

  replaceAuthoritative(next: AuthoritativeSaveResult) {
    this.cancelTimer();
    this.localDraft = next.draft;
    this.authoritativeDraft = next.draft;
    this.authoritativeVersion = next.version;
    this.localRevision += 1;
    this.dirty = false;
    this.setState('saved');
    this.options.onAuthoritative?.(next, { applyToLocalDraft: true });
  }

  async flush() {
    this.cancelTimer();
    if (this.inFlight) await this.inFlight;
    while (this.dirty && this.state !== 'conflict' && this.state !== 'retry') {
      await this.saveNow();
      if (this.inFlight) await this.inFlight;
    }
  }

  retry() {
    if (this.state !== 'retry') return;
    this.setState('dirty');
    this.schedule(0);
  }

  dispose() {
    this.cancelTimer();
  }

  private schedule(delay = this.options.debounceMs) {
    this.cancelTimer();
    this.timer = setTimeout(() => {
      void this.saveNow();
    }, delay);
  }

  private saveNow() {
    if (this.inFlight) return this.inFlight;
    if (!this.dirty || this.state === 'conflict') return Promise.resolve();
    const draftToSave = this.localDraft;
    const versionToSave = this.authoritativeVersion;
    const revisionAtSaveStart = this.localRevision;
    this.dirty = false;
    this.setState('saving');
    this.inFlight = this.save(draftToSave, versionToSave)
      .then((result) => {
        this.authoritativeVersion = result.version;
        this.authoritativeDraft = result.draft;
        const applyToLocalDraft = this.localRevision === revisionAtSaveStart;
        if (applyToLocalDraft) {
          this.localDraft = result.draft;
        }
        this.options.onAuthoritative?.(result, { applyToLocalDraft });
        this.setState(this.dirty ? 'dirty' : 'saved');
        if (this.dirty) this.schedule(0);
      })
      .catch((error: unknown) => {
        if (isVersionConflict(error)) {
          this.dirty = false;
          this.setState('conflict');
          return;
        }
        this.dirty = true;
        this.setState('retry');
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  private cancelTimer() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private setState(next: SaveState) {
    this.state = next;
    this.options.onChange?.(next);
  }
}

const isVersionConflict = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === 'VERSION_CONFLICT';

const removeEmpty = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(removeEmpty).filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, removeEmpty(item)] as const)
      .filter(([, item]) => item !== undefined);
    if (!entries.length) return undefined;
    return Object.fromEntries(entries);
  }
  if (typeof value === 'string' && !value.trim()) return undefined;
  return value;
};
