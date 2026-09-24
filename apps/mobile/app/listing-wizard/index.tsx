import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { router, useNavigation } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  currentPublisherDeclaration,
  type GuidedPhotoLabel,
  type ListingCategory,
  type ListingSubmissionResult,
  type OwnerMediaDto,
} from '@rental/contracts';
import { ApiRequestError, isAuthenticationError } from '../../src/auth/api';
import { loadDeviceInfo } from '../../src/auth/deviceIdentity';
import { clearSession, loadSession } from '../../src/auth/sessionStore';
import {
  createListingDraft,
  deleteListingMedia,
  getListingDraft,
  listListingMedia,
  listMyListings,
  reorderListingMedia,
  submitListingDraft,
  updateListingDraft,
  uploadListingPhoto,
  type LocalPhotoAsset,
} from '../../src/listings/listingApi';
import { clearDraftReference, loadDraftReference, saveDraftReference } from '../../src/listings/draftStore';
import {
  DraftCreateIdempotencyController,
  ListingAutosaveController,
  NavigationAuthorizationController,
  SubmissionController,
  amenitiesCatalog,
  availabilityDateInput,
  availabilityDateValidationMessage,
  canSubmitWithSaveState,
  categoryText,
  createInitialDraft,
  draftFromListing,
  getWizardMissingFields,
  guardedSubmit,
  guidedPhotoLabelText,
  hasNoDocumentUploadSurface,
  hasPublisherAccess,
  missingGuidedPhotoLabels,
  ownerFacingSubmissionMessage,
  parseAvailabilityDateInput,
  requiredGuidedPhotoLabels,
  shouldConfirmNavigation,
  toUpdateRequest,
  visibleDetailFieldsForCategory,
  wizardSteps,
  type ListingWizardDraft,
  type ReviewAcceptanceState,
  type SaveState,
  type WizardStep,
} from '../../src/listings/wizardState';
import { theme } from '../../src/theme';

export default function ListingWizardScreen() {
  const navigation = useNavigation();
  const [token, setToken] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [listingId, setListingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ListingWizardDraft>(() => createInitialDraft());
  const [version, setVersion] = useState(1);
  const [step, setStep] = useState<WizardStep>('type');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [media, setMedia] = useState<OwnerMediaDto[]>([]);
  const [mediaOrderVersion, setMediaOrderVersion] = useState(1);
  const [mediaBusyId, setMediaBusyId] = useState<string | null>(null);
  const [uploadingLabel, setUploadingLabel] = useState<GuidedPhotoLabel | null>(null);
  const [acceptance, setAcceptance] = useState<ReviewAcceptanceState>({
    declarationAccepted: false,
    termsAccepted: false,
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [clientValidationError, setClientValidationError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submission, setSubmission] = useState<ListingSubmissionResult | null>(null);
  const submitAttemptKey = useRef<string | null>(null);
  const autosave = useRef<ListingAutosaveController | null>(null);
  const saveStateRef = useRef<SaveState>('idle');
  const stepRef = useRef<WizardStep>('type');
  const navigationAuthorization = useRef(new NavigationAuthorizationController()).current;
  const submitController = useRef(new SubmissionController<ListingSubmissionResult>()).current;
  const createDraftKeys = useRef(
    new DraftCreateIdempotencyController(() => stableKey('create-draft')),
  ).current;

  const runConfirmedNavigation = useCallback((navigate: () => void) => {
    navigationAuthorization.authorizeNextAttempt();
    try {
      navigate();
    } catch (caught) {
      navigationAuthorization.reset();
      throw caught;
    }
  }, [navigationAuthorization]);

  useEffect(() => {
    saveStateRef.current = saveState;
  }, [saveState]);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  useEffect(() => {
    const confirmLeave = (leave: () => void) => {
      if (!shouldConfirmNavigation(saveStateRef.current)) {
        leave();
        return;
      }
      Alert.alert('Leave listing wizard?', 'Unsaved changes may be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ]);
    };
    const hardwareSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!shouldConfirmNavigation(saveStateRef.current)) return false;
      confirmLeave(() => runConfirmedNavigation(() => router.replace('/')));
      return true;
    });
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (navigationAuthorization.consumeAuthorizedAttempt()) return;
      if (!shouldConfirmNavigation(saveStateRef.current)) return;
      event.preventDefault();
      confirmLeave(() => {
        runConfirmedNavigation(() => navigation.dispatch(event.data.action));
      });
    });
    return () => {
      navigationAuthorization.reset();
      hardwareSubscription.remove();
      unsubscribe();
    };
  }, [navigation, navigationAuthorization, runConfirmedNavigation]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const loadedDevice = await loadDeviceInfo(platformName(), {
          ...(process.env.EXPO_PUBLIC_APP_ENV ? { appEnv: process.env.EXPO_PUBLIC_APP_ENV } : {}),
          ...(process.env.EXPO_PUBLIC_DEV_DEVICE_ID
            ? { devDeviceId: process.env.EXPO_PUBLIC_DEV_DEVICE_ID }
            : {}),
        });
        setDeviceId(loadedDevice.deviceId);
        const stored = await loadSession();
        if (!stored) {
          router.replace('/');
          return;
        }
        setToken(stored.identityToken);
        const canPost = hasPublisherAccess(stored.user.roles, stored.user.activeRole);
        setAuthorized(canPost);
        if (!canPost) return;

        const localReference = await loadDraftReference();
        const listings = await listMyListings(stored.identityToken);
        const localDraft =
          localReference?.listingId &&
          listings.find((item) => item.id === localReference.listingId && item.status === 'draft');
        const firstDraft = localDraft ?? listings.find((item) => item.status === 'draft');
        if (!firstDraft) return;
        const authoritative = await getListingDraft(stored.identityToken, firstDraft.id);
        if (!mounted) return;
        const nextDraft = draftFromListing(authoritative);
        setListingId(authoritative.id);
        setDraft(nextDraft);
        setVersion(authoritative.version);
        setStep(localReference?.listingId === authoritative.id ? localReference.step : 'location');
        await saveDraftReference({
          listingId: authoritative.id,
          category: authoritative.category,
          version: authoritative.version,
          step: localReference?.listingId === authoritative.id ? localReference.step : 'location',
          updatedAt: authoritative.updatedAt,
        });
        await refreshMedia(stored.identityToken, authoritative.id);
        attachAutosave(stored.identityToken, authoritative.id, nextDraft, authoritative.version);
      } catch (caught) {
        await handleApiError(caught);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
      autosave.current?.dispose();
    };
  }, []);

  const missingFields = useMemo(
    () => getWizardMissingFields(draft, media, acceptance),
    [acceptance, draft, media],
  );
  const missingPhotoLabels = useMemo(() => missingGuidedPhotoLabels(media), [media]);

  const attachAutosave = (
    identityToken: string,
    id: string,
    initialDraft: ListingWizardDraft,
    initialVersion: number,
  ) => {
    autosave.current?.dispose();
    autosave.current = new ListingAutosaveController(
      { draft: initialDraft, version: initialVersion },
      async (nextDraft, expectedVersion) => {
        const updated = await updateListingDraft(
          identityToken,
          id,
          toUpdateRequest(nextDraft, expectedVersion),
        );
        const authoritativeDraft = draftFromListing(updated);
        return { draft: authoritativeDraft, version: updated.version };
      },
      {
        debounceMs: 900,
        onChange: setSaveState,
        onAuthoritative: (result, context) => {
          setVersion(result.version);
          if (context.applyToLocalDraft) {
            setDraft(result.draft);
          }
          void saveDraftReference({
            listingId: id,
            category: result.draft.category,
            version: result.version,
            step: stepRef.current,
            updatedAt: new Date().toISOString(),
          });
        },
      },
    );
  };

  const handleClientValidationError = useCallback((nextError: string) => {
    setClientValidationError(nextError);
    if (!nextError) {
      setError((current) => (current === availabilityDateValidationMessage ? '' : current));
    }
  }, []);

  const refreshMedia = async (identityToken = token, id = listingId) => {
    if (!identityToken || !id) return;
    const result = await listListingMedia(identityToken, id);
    setMedia(result.results);
    setMediaOrderVersion(result.orderVersion);
  };

  const handleApiError = async (caught: unknown) => {
    if (isAuthenticationError(caught)) {
      await clearSession();
      setError('Your session expired. Please sign in again.');
      router.replace('/');
      return;
    }
    setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
  };

  const updateDraft = (next: ListingWizardDraft) => {
    setDraft(next);
    autosave.current?.edit(next);
  };

  const ensureDraft = async () => {
    if (!token) return null;
    if (listingId) return listingId;
    setError('');
    const created = await createListingDraft(
      token,
      { category: draft.category },
      createDraftKeys.current(),
    );
    createDraftKeys.resolve();
    const nextDraft = draftFromListing(created);
    setListingId(created.id);
    setDraft(nextDraft);
    setVersion(created.version);
    await saveDraftReference({
      listingId: created.id,
      category: created.category,
      version: created.version,
      step: 'location',
      updatedAt: created.updatedAt,
    });
    attachAutosave(token, created.id, nextDraft, created.version);
    return created.id;
  };

  const goToStep = async (nextStep: WizardStep) => {
    try {
      setError('');
      if (nextStep !== 'type') {
        if (clientValidationError) {
          setError(clientValidationError);
          return;
        }
        const ensuredId = await ensureDraft();
        await autosave.current?.flush();
        if (autosave.current && !canSubmitWithSaveState(autosave.current.state)) {
          setError('Resolve the draft save state before changing steps.');
          return;
        }
        if (ensuredId) {
          await saveDraftReference({
            listingId: ensuredId,
            category: autosave.current?.draft.category ?? draft.category,
            version: autosave.current?.version ?? version,
            step: nextStep,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      setStep(nextStep);
    } catch (caught) {
      await handleApiError(caught);
    }
  };

  const nextStep = () => {
    const index = wizardSteps.indexOf(step);
    const next = wizardSteps[Math.min(index + 1, wizardSteps.length - 1)] ?? step;
    void goToStep(next);
  };

  const previousStep = () => {
    const index = wizardSteps.indexOf(step);
    const next = wizardSteps[Math.max(index - 1, 0)] ?? step;
    void goToStep(next);
  };

  const choosePhoto = async (guidedLabel: GuidedPhotoLabel) => {
    if (!token || !listingId) return;
    if (uploadingLabel) return;
    try {
      setError('');
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError('Photo access is needed to add listing photos.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.82,
        allowsEditing: false,
      });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset) return;
      const localAsset: LocalPhotoAsset = {
        uri: asset.uri,
        fileName: asset.fileName ?? `${guidedLabel}.jpg`,
        ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
        ...(asset.fileSize !== undefined ? { sizeBytes: asset.fileSize } : {}),
        width: asset.width,
        height: asset.height,
      };
      setUploadingLabel(guidedLabel);
      const updated = await uploadListingPhoto(token, listingId, localAsset, guidedLabel);
      setMedia(updated.results);
      setMediaOrderVersion(updated.orderVersion);
      setMessage('Photo uploaded.');
    } catch (caught) {
      await handleApiError(caught);
    } finally {
      setUploadingLabel(null);
    }
  };

  const movePhoto = async (mediaId: string, direction: -1 | 1) => {
    if (!token || !listingId) return;
    const index = media.findIndex((item) => item.id === mediaId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= media.length) return;
    const ids = media.map((item) => item.id);
    const currentId = ids[index];
    const targetId = ids[target];
    if (!currentId || !targetId) return;
    ids[index] = targetId;
    ids[target] = currentId;
    try {
      setMediaBusyId(mediaId);
      const updated = await reorderListingMedia(token, listingId, {
        version: mediaOrderVersion,
        orderedMediaIds: ids,
      });
      setMedia(updated.results);
      setMediaOrderVersion(updated.orderVersion);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'VERSION_CONFLICT') {
        await refreshMedia();
        setError('Photo order changed elsewhere. Review the refreshed order and try again.');
      } else {
        await handleApiError(caught);
      }
    } finally {
      setMediaBusyId(null);
    }
  };

  const removePhoto = async (mediaId: string) => {
    if (!token || !listingId) return;
    try {
      setMediaBusyId(mediaId);
      await deleteListingMedia(token, listingId, mediaId, stableKey(`delete-${mediaId}`));
      await refreshMedia();
    } catch (caught) {
      await handleApiError(caught);
    } finally {
      setMediaBusyId(null);
    }
  };

  const submit = async () => {
    if (!token || !listingId || !deviceId || submitting || !autosave.current) return;
    try {
      setError('');
      if (clientValidationError) {
        setError(clientValidationError);
        return;
      }
      const result = await guardedSubmit({
        autosave: autosave.current,
        acceptance,
        controller: submitController,
        submit: async (body) => {
          setSubmitting(true);
          submitAttemptKey.current ??= stableKey(`submit-${listingId}`);
          return submitListingDraft(token, listingId, deviceId, submitAttemptKey.current, body);
        },
      });
      setSubmission(result);
      setVersion(result.version);
      if (result.status === 'live' || result.status === 'manual_review') {
        await clearDraftReference();
        submitAttemptKey.current = null;
      }
      setMessage(ownerFacingSubmissionMessage(result, autosave.current.draft));
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        if (caught.code === 'VERSION_CONFLICT') {
          setError('This draft changed on the server. Reload it before submitting.');
          return;
        }
        if (caught.code === 'STATE_CONFLICT') {
          setError('This listing can no longer be submitted from the draft wizard.');
          return;
        }
        if (caught.code === 'IDEMPOTENCY_CONFLICT') {
          setError('This submit attempt conflicts with an earlier request. Start a fresh submit attempt.');
          submitAttemptKey.current = null;
          return;
        }
        if (caught.code === 'VALIDATION_FAILED') {
          setError('Some required details are missing. Review the highlighted items and try again.');
          return;
        }
      }
      setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmLeave = (leave: () => void) => {
    if (shouldConfirmNavigation(saveStateRef.current)) {
      Alert.alert('Leave listing wizard?', 'Unsaved changes may be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ]);
      return;
    }
    leave();
  };

  const abandon = () => {
    confirmLeave(() => runConfirmedNavigation(() => router.replace('/')));
  };

  const retrySave = async () => {
    if (!autosave.current) return;
    try {
      setError('');
      if (clientValidationError) {
        setError(clientValidationError);
        return;
      }
      autosave.current.retry();
      await autosave.current.flush();
      setMessage(autosave.current.state === 'saved' ? 'Draft saved.' : 'Save still needs attention.');
    } catch (caught) {
      await handleApiError(caught);
    }
  };

  const reloadServerDraft = () => {
    Alert.alert(
      'Reload server draft?',
      'This discards unresolved local edits and replaces the form with the latest server draft.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reload',
          style: 'destructive',
          onPress: () => {
            void performServerReload();
          },
        },
      ],
    );
  };

  const performServerReload = async () => {
    if (!token || !listingId) return;
    try {
      setError('');
      const authoritative = await getListingDraft(token, listingId);
      const nextDraft = draftFromListing(authoritative);
      setDraft(nextDraft);
      setVersion(authoritative.version);
      setClientValidationError('');
      attachAutosave(token, listingId, nextDraft, authoritative.version);
      await saveDraftReference({
        listingId,
        category: authoritative.category,
        version: authoritative.version,
        step,
        updatedAt: authoritative.updatedAt,
      });
      await refreshMedia(token, listingId);
      setMessage('Reloaded the latest server draft.');
    } catch (caught) {
      await handleApiError(caught);
    }
  };

  if (loading) return <Centered text="Loading listing wizard" />;
  if (!authorized) {
    return (
      <View style={styles.container}>
        <Text accessibilityRole="header" style={styles.title}>
          Owner access required
        </Text>
        <Text style={styles.subtitle}>
          Switch to a property owner or PG manager role before posting a property.
        </Text>
        <PrimaryButton title="Back to account" onPress={() => router.replace('/')} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <View>
            <Text accessibilityRole="header" style={styles.title}>
              Post property
            </Text>
            <Text style={styles.subtitle}>Step {wizardSteps.indexOf(step) + 1} of {wizardSteps.length}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={abandon} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Close</Text>
          </Pressable>
        </View>
        <Progress step={step} saveState={saveState} />
        <SaveRecoveryControls saveState={saveState} onRetry={retrySave} onReload={reloadServerDraft} />
        {step === 'type' && <TypeStep draft={draft} onChange={updateDraft} />}
        {step === 'location' && <LocationStep draft={draft} onChange={updateDraft} />}
        {step === 'costs' && <CostsStep draft={draft} onChange={updateDraft} />}
        {step === 'details' && (
          <DetailsStep
            draft={draft}
            onChange={updateDraft}
            onClientValidationError={handleClientValidationError}
          />
        )}
        {step === 'amenities' && <AmenitiesStep draft={draft} onChange={updateDraft} />}
        {step === 'photos' && (
          <PhotosStep
            media={media}
            busyId={mediaBusyId}
            missingLabels={missingPhotoLabels}
            uploadingLabel={uploadingLabel}
            onPick={choosePhoto}
            onMove={movePhoto}
            onDelete={removePhoto}
          />
        )}
        {step === 'review' && (
          <ReviewStep
            draft={draft}
            media={media}
            missingFields={missingFields}
            acceptance={acceptance}
            submission={submission}
            submitting={submitting}
            onAcceptance={setAcceptance}
            onSubmit={submit}
          />
        )}
        <Feedback message={message} error={error} />
        <View style={styles.footer}>
          <PrimaryButton title="Back" onPress={previousStep} disabled={step === 'type' || submitting} secondary />
          {step === 'review' ? (
            <PrimaryButton title="Submit listing" onPress={submit} busy={submitting} disabled={submitting} />
          ) : (
            <PrimaryButton title="Continue" onPress={nextStep} disabled={submitting} />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TypeStep({
  draft,
  onChange,
}: {
  draft: ListingWizardDraft;
  onChange: (draft: ListingWizardDraft) => void;
}) {
  const categories = Object.keys(categoryText) as ListingCategory[];
  return (
    <Section title="Listing type">
      <Text style={styles.helper}>Choose the category that best matches this rental.</Text>
      <View style={styles.grid}>
        {categories.map((category) => (
          <Choice
            key={category}
            label={categoryText[category]}
            selected={draft.category === category}
            onPress={() => onChange({ ...createInitialDraft(category), title: draft.title })}
          />
        ))}
      </View>
    </Section>
  );
}

function LocationStep({
  draft,
  onChange,
}: {
  draft: ListingWizardDraft;
  onChange: (draft: ListingWizardDraft) => void;
}) {
  const address = draft.location?.address ?? {};
  const location = draft.location ?? {};
  const setAddress = (patch: typeof address) =>
    onChange({ ...draft, location: { ...location, address: { ...address, ...patch } } });
  return (
    <Section title="Location">
      <Text style={styles.privacyNote}>
        Exact address is private. It is used for owner workflow checks and must not appear in public previews.
      </Text>
      <Field label="Address line 1" value={address.addressLine1 ?? ''} onChangeText={(value) => setAddress({ addressLine1: value })} />
      <Field label="Address line 2" value={address.addressLine2 ?? ''} onChangeText={(value) => setAddress({ addressLine2: value })} />
      <Field label="Locality" value={address.locality ?? ''} onChangeText={(value) => setAddress({ locality: value })} />
      <Field label="City" value={address.city ?? ''} onChangeText={(value) => setAddress({ city: value })} />
      <Field label="State" value={address.state ?? ''} onChangeText={(value) => setAddress({ state: value })} />
      <Field label="Postal code" value={address.postalCode ?? ''} keyboardType="number-pad" onChangeText={(value) => setAddress({ postalCode: value })} />
      <Field label="Public location or landmark" value={location.publicLocationLabel ?? ''} onChangeText={(value) => onChange({ ...draft, location: { ...location, publicLocationLabel: value } })} />
      <Segmented
        label="Public location style"
        values={[
          ['locality_only', 'Locality'],
          ['near_landmark', 'Near landmark'],
          ['approximate_area', 'Approx area'],
        ]}
        selected={location.publicLocationMode ?? 'near_landmark'}
        onSelect={(value) => onChange({ ...draft, location: { ...location, publicLocationMode: value as 'locality_only' | 'near_landmark' | 'approximate_area' } })}
      />
    </Section>
  );
}

function CostsStep({
  draft,
  onChange,
}: {
  draft: ListingWizardDraft;
  onChange: (draft: ListingWizardDraft) => void;
}) {
  const cost = draft.cost ?? {};
  const setCost = (patch: typeof cost) => onChange({ ...draft, cost: { ...cost, ...patch } });
  return (
    <Section title="Rent and costs">
      <MoneyField label="Monthly rent" value={cost.baseRentRupees} onChange={(value) => setCost({ baseRentRupees: value })} />
      <MoneyField label="Security deposit" value={cost.depositRupees} onChange={(value) => setCost({ depositRupees: value })} />
      <MoneyField label="Maintenance charge" value={cost.maintenanceRupees} onChange={(value) => setCost({ maintenanceRupees: value })} />
      <MoneyField label="Meal charge" value={cost.mealChargeRupees} onChange={(value) => setCost({ mealChargeRupees: value })} />
      <Segmented
        label="Electricity"
        values={[
          ['included', 'Included'],
          ['metered', 'Metered'],
          ['fixed', 'Fixed'],
          ['actuals', 'Actuals'],
          ['not_included', 'Not included'],
        ]}
        selected={cost.electricityMethod ?? ''}
        onSelect={(value) => setCost({ electricityMethod: value as NonNullable<typeof cost.electricityMethod> })}
      />
      <MoneyField label="Water charge" value={cost.waterRupees} onChange={(value) => setCost({ waterRupees: value })} />
      <MoneyField label="Wi-Fi charge" value={cost.wifiRupees} onChange={(value) => setCost({ wifiRupees: value })} />
    </Section>
  );
}

function DetailsStep({
  draft,
  onChange,
  onClientValidationError,
}: {
  draft: ListingWizardDraft;
  onChange: (draft: ListingWizardDraft) => void;
  onClientValidationError: (error: string) => void;
}) {
  const details = draft.details ?? {};
  const fields = visibleDetailFieldsForCategory(draft.category);
  const setDetails = (patch: typeof details) => onChange({ ...draft, details: { ...details, ...patch } });
  const [availabilityText, setAvailabilityText] = useState(() =>
    availabilityDateInput(details.availabilityDate),
  );
  const [availabilityError, setAvailabilityError] = useState('');

  useEffect(() => {
    if (!availabilityError) {
      setAvailabilityText(availabilityDateInput(details.availabilityDate));
    }
  }, [details.availabilityDate, availabilityError]);

  useEffect(
    () => () => {
      onClientValidationError('');
    },
    [onClientValidationError],
  );

  const changeAvailabilityDate = (value: string) => {
    setAvailabilityText(value);
    const parsed = parseAvailabilityDateInput(value);
    if (!parsed.ok) {
      setAvailabilityError(parsed.error);
      onClientValidationError(parsed.error);
      return;
    }
    setAvailabilityError('');
    onClientValidationError('');
    setDetails({ availabilityDate: parsed.isoDate });
  };

  return (
    <Section title="Property details">
      <Field label="Title" value={draft.title ?? ''} onChangeText={(value) => onChange({ ...draft, title: value })} />
      <MultilineField label="Description" value={draft.description ?? ''} onChangeText={(value) => onChange({ ...draft, description: value })} />
      {fields.includes('details.bhk') && <NumberField label="BHK" value={details.bhk} onChange={(value) => setDetails({ bhk: value })} />}
      {fields.includes('details.roomType') && <Field label="Room type" value={details.roomType ?? ''} onChangeText={(value) => setDetails({ roomType: value })} />}
      {fields.includes('details.sharingCount') && <NumberField label="Sharing count" value={details.sharingCount} onChange={(value) => setDetails({ sharingCount: value })} />}
      {fields.includes('details.roomCount') && <NumberField label="Room count" value={details.roomCount} onChange={(value) => setDetails({ roomCount: value })} />}
      {fields.includes('details.bathroomCount') && <NumberField label="Bathrooms" value={details.bathroomCount} onChange={(value) => setDetails({ bathroomCount: value })} />}
      {fields.includes('details.totalBeds') && <NumberField label="Total beds" value={details.totalBeds} onChange={(value) => setDetails({ totalBeds: value })} />}
      {fields.includes('details.availableBeds') && <NumberField label="Available beds" value={details.availableBeds} onChange={(value) => setDetails({ availableBeds: value })} />}
      {fields.includes('details.floor') && <NumberField label="Floor" value={details.floor} onChange={(value) => setDetails({ floor: value })} />}
      {fields.includes('details.floorsInHouse') && <NumberField label="Floors in house" value={details.floorsInHouse} onChange={(value) => setDetails({ floorsInHouse: value })} />}
      {fields.includes('details.sizeSqFt') && <NumberField label="Size in sq ft" value={details.sizeSqFt} onChange={(value) => setDetails({ sizeSqFt: value })} />}
      <Field
        label="Availability date"
        value={availabilityText}
        placeholder="YYYY-MM-DD"
        helper="Use YYYY-MM-DD."
        error={availabilityError}
        maxLength={10}
        onChangeText={changeAvailabilityDate}
      />
      <NumberField label="Minimum stay months" value={details.minimumStayMonths} onChange={(value) => setDetails({ minimumStayMonths: value })} />
      <NumberField label="Notice period days" value={details.noticePeriodDays} onChange={(value) => setDetails({ noticePeriodDays: value })} />
      <Segmented
        label="Furnishing"
        values={[
          ['unfurnished', 'Unfurnished'],
          ['semi_furnished', 'Semi'],
          ['furnished', 'Furnished'],
        ]}
        selected={details.furnishing ?? ''}
        onSelect={(value) => setDetails({ furnishing: value as NonNullable<typeof details.furnishing> })}
      />
      {fields.includes('details.roomAvailable') && <Toggle label="Room available" selected={details.roomAvailable === true} onPress={() => setDetails({ roomAvailable: details.roomAvailable !== true })} />}
      {fields.includes('details.bedAvailable') && <Toggle label="Bed available" selected={details.bedAvailable === true} onPress={() => setDetails({ bedAvailable: details.bedAvailable !== true })} />}
      {fields.includes('details.unitAvailable') && <Toggle label="Unit available" selected={details.unitAvailable === true} onPress={() => setDetails({ unitAvailable: details.unitAvailable !== true })} />}
    </Section>
  );
}

function AmenitiesStep({
  draft,
  onChange,
}: {
  draft: ListingWizardDraft;
  onChange: (draft: ListingWizardDraft) => void;
}) {
  const policies = draft.policies ?? {};
  const amenities = draft.amenities ?? [];
  const setPolicies = (patch: typeof policies) => onChange({ ...draft, policies: { ...policies, ...patch } });
  const toggleAmenity = (key: string) =>
    onChange({
      ...draft,
      amenities: amenities.includes(key) ? amenities.filter((item) => item !== key) : [...amenities, key],
    });
  return (
    <Section title="Amenities and policies">
      <View style={styles.grid}>
        {amenitiesCatalog.map((amenity) => (
          <Choice
            key={amenity.key}
            label={amenity.label}
            selected={amenities.includes(amenity.key)}
            onPress={() => toggleAmenity(amenity.key)}
          />
        ))}
      </View>
      <Segmented
        label="Family or bachelor preference"
        values={[
          ['family', 'Family'],
          ['bachelors', 'Bachelors'],
          ['family_or_bachelors', 'Both'],
        ]}
        selected={policies.familyBachelorPreference ?? ''}
        onSelect={(value) => setPolicies({ familyBachelorPreference: value as NonNullable<typeof policies.familyBachelorPreference> })}
      />
      <Segmented
        label="Parking"
        values={[
          ['none', 'None'],
          ['two_wheeler', '2-wheeler'],
          ['four_wheeler', '4-wheeler'],
          ['two_and_four_wheeler', 'Both'],
        ]}
        selected={policies.parking ?? ''}
        onSelect={(value) => setPolicies({ parking: value as NonNullable<typeof policies.parking> })}
      />
      <Segmented
        label="Bathroom access"
        values={[
          ['attached', 'Attached'],
          ['private', 'Private'],
          ['shared', 'Shared'],
        ]}
        selected={policies.bathroomAccess ?? ''}
        onSelect={(value) => setPolicies({ bathroomAccess: value as NonNullable<typeof policies.bathroomAccess> })}
      />
      <Segmented
        label="Cooking"
        values={[
          ['allowed', 'Allowed'],
          ['limited', 'Limited'],
          ['not_allowed', 'Not allowed'],
        ]}
        selected={policies.cooking ?? ''}
        onSelect={(value) => setPolicies({ cooking: value as NonNullable<typeof policies.cooking> })}
      />
      <Segmented
        label="Meals"
        values={[
          ['included', 'Included'],
          ['available_paid', 'Paid'],
          ['not_available', 'No meals'],
        ]}
        selected={policies.meals ?? ''}
        onSelect={(value) => setPolicies({ meals: value as NonNullable<typeof policies.meals> })}
      />
      <Field label="Tenant preference" value={(policies.tenantPreference ?? []).join(', ')} onChangeText={(value) => setPolicies({ tenantPreference: splitList(value) })} />
      <Field label="House rules" value={(policies.houseRules ?? []).join(', ')} onChangeText={(value) => setPolicies({ houseRules: splitList(value) })} />
      <Field label="Visitor policy" value={policies.visitorPolicy ?? ''} onChangeText={(value) => setPolicies({ visitorPolicy: value })} />
      <Field label="Curfew" value={policies.curfew ?? ''} onChangeText={(value) => setPolicies({ curfew: value })} />
      <Toggle
        label="I do not charge brokerage"
        selected={draft.zeroBrokerageClaimed === true}
        onPress={() => onChange({ ...draft, zeroBrokerageClaimed: draft.zeroBrokerageClaimed !== true })}
      />
    </Section>
  );
}

function PhotosStep({
  media,
  busyId,
  missingLabels,
  uploadingLabel,
  onPick,
  onMove,
  onDelete,
}: {
  media: OwnerMediaDto[];
  busyId: string | null;
  missingLabels: GuidedPhotoLabel[];
  uploadingLabel: GuidedPhotoLabel | null;
  onPick: (label: GuidedPhotoLabel) => void;
  onMove: (mediaId: string, direction: -1 | 1) => void;
  onDelete: (mediaId: string) => void;
}) {
  const uploadLabels = [...requiredGuidedPhotoLabels, 'kitchen', 'common_area', 'other'] as GuidedPhotoLabel[];
  return (
    <Section title="Photos">
      <Text style={styles.helper}>Add guided photos. Required: cover, room, bathroom, exterior, and kitchen or common area.</Text>
      {!hasNoDocumentUploadSurface() && <Text style={styles.errorText}>Unsupported upload labels detected.</Text>}
      <View style={styles.grid}>
        {uploadLabels.map((label) => (
          <PrimaryButton
            key={label}
            title={uploadingLabel === label ? 'Uploading...' : `Add ${guidedPhotoLabelText[label]}`}
            onPress={() => onPick(label)}
            busy={uploadingLabel === label}
            disabled={uploadingLabel !== null}
            secondary
          />
        ))}
      </View>
      {missingLabels.length > 0 && (
        <Text accessibilityRole="alert" style={styles.warning}>
          Missing: {missingLabels.map((label) => guidedPhotoLabelText[label]).join(', ')}
        </Text>
      )}
      {media.map((item, index) => (
        <View key={item.id} style={styles.mediaRow}>
          <View style={styles.mediaThumb}>
            <Image
              accessibilityLabel={`${guidedPhotoLabelText[item.guidedLabel ?? 'other']} photo`}
              source={{ uri: item.urls.thumbnail }}
              style={styles.mediaImage}
            />
          </View>
          <View style={styles.mediaBody}>
            <Text style={styles.label}>{guidedPhotoLabelText[item.guidedLabel ?? 'other']}</Text>
            <Text style={styles.helper}>{item.width} x {item.height} • {Math.round(item.bytes / 1024)} KB</Text>
          </View>
          <View style={styles.mediaActions}>
            <SmallButton label="Up" disabled={uploadingLabel !== null || index === 0 || busyId === item.id} onPress={() => onMove(item.id, -1)} />
            <SmallButton label="Down" disabled={uploadingLabel !== null || index === media.length - 1 || busyId === item.id} onPress={() => onMove(item.id, 1)} />
            <SmallButton label="Delete" disabled={uploadingLabel !== null || busyId === item.id} danger onPress={() => onDelete(item.id)} />
          </View>
        </View>
      ))}
    </Section>
  );
}

function ReviewStep({
  draft,
  media,
  missingFields,
  acceptance,
  submission,
  submitting,
  onAcceptance,
  onSubmit,
}: {
  draft: ListingWizardDraft;
  media: OwnerMediaDto[];
  missingFields: ReturnType<typeof getWizardMissingFields>;
  acceptance: ReviewAcceptanceState;
  submission: ListingSubmissionResult | null;
  submitting: boolean;
  onAcceptance: (acceptance: ReviewAcceptanceState) => void;
  onSubmit: () => void;
}) {
  return (
    <Section title="Review and submit">
      <Summary label="Type" value={categoryText[draft.category]} />
      <Summary label="Title" value={draft.title ?? 'Missing'} />
      <Summary label="Public location" value={draft.location?.publicLocationLabel ?? 'Missing'} />
      <Summary label="Monthly rent" value={formatRupees(draft.cost?.baseRentRupees)} />
      <Summary label="Photos" value={`${media.length} uploaded`} />
      <Text style={styles.privacyNote}>Private exact address is not shown in this review or after publication.</Text>
      {missingFields.length > 0 && (
        <View style={styles.warningBox}>
          <Text accessibilityRole="alert" style={styles.warningTitle}>Required before submit</Text>
          {missingFields.map((field) => (
            <Text key={field.key} style={styles.warning}>• {friendlyMissingField(field.key)}</Text>
          ))}
        </View>
      )}
      <Text style={styles.declaration}>{currentPublisherDeclaration.text}</Text>
      <Toggle
        label={`I accept declaration ${currentPublisherDeclaration.version}`}
        selected={acceptance.declarationAccepted}
        onPress={() => onAcceptance({ ...acceptance, declarationAccepted: !acceptance.declarationAccepted })}
      />
      <Toggle
        label="I accept the current terms"
        selected={acceptance.termsAccepted}
        onPress={() => onAcceptance({ ...acceptance, termsAccepted: !acceptance.termsAccepted })}
      />
      <PrimaryButton
        title={submitting ? 'Submitting...' : 'Submit listing'}
        busy={submitting}
        disabled={submitting}
        onPress={onSubmit}
      />
      {submission && (
        <Text style={styles.successText}>
          {submission.manualReviewRequired ? 'Submitted for manual review.' : 'Listing is live.'}
        </Text>
      )}
    </Section>
  );
}

function Progress({ step, saveState }: { step: WizardStep; saveState: SaveState }) {
  return (
    <View accessible accessibilityLabel={`Current step ${wizardSteps.indexOf(step) + 1} of ${wizardSteps.length}. Save status ${saveState}.`} style={styles.progress}>
      {wizardSteps.map((item) => (
        <View key={item} style={[styles.progressDot, item === step && styles.progressDotActive]} />
      ))}
      <Text style={styles.saveState}>{saveStateLabel(saveState)}</Text>
    </View>
  );
}

function SaveRecoveryControls({
  saveState,
  onRetry,
  onReload,
}: {
  saveState: SaveState;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (saveState !== 'retry' && saveState !== 'conflict') return null;
  return (
    <View style={styles.recoveryBox}>
      <Text accessibilityRole="alert" style={styles.warningTitle}>
        {saveState === 'retry' ? 'Draft save failed' : 'Draft conflict detected'}
      </Text>
      <Text style={styles.warning}>
        {saveState === 'retry'
          ? 'Retry saving before you continue or submit.'
          : 'Reload the latest server draft to resolve this conflict. Local unresolved edits will be discarded.'}
      </Text>
      {saveState === 'retry' ? (
        <PrimaryButton title="Retry save" onPress={onRetry} secondary />
      ) : (
        <PrimaryButton title="Reload server draft" onPress={onReload} secondary />
      )}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  helper,
  error,
  maxLength,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'number-pad';
  helper?: string;
  error?: string;
  maxLength?: number;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {helper ? (
        <Text style={styles.helper}>
          {helper}
        </Text>
      ) : null}
      <TextInput
        accessibilityHint={error || helper}
        accessibilityLabel={label}
        keyboardType={keyboardType ?? 'default'}
        maxLength={maxLength}
        onChangeText={onChangeText}
        placeholder={placeholder}
        style={[styles.input, error && styles.inputError]}
        value={value}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function MultilineField({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        multiline
        onChangeText={onChangeText}
        style={[styles.input, styles.multiline]}
        value={value}
      />
    </View>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number | undefined) => void }) {
  return <Field label={label} value={value === undefined ? '' : String(value)} keyboardType="number-pad" onChangeText={(text) => onChange(parseInteger(text))} />;
}

function MoneyField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number | undefined) => void }) {
  return <NumberField label={`${label} (INR)`} value={value} onChange={onChange} />;
}

function Segmented({
  label,
  values,
  selected,
  onSelect,
}: {
  label: string;
  values: [string, string][];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {values.map(([value, text]) => (
          <Choice key={value} label={text} selected={selected === value} onPress={() => onSelect(value)} />
        ))}
      </View>
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function Toggle({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={styles.toggle}
    >
      <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
        {selected && <Text style={styles.checkmark}>✓</Text>}
      </View>
      <Text style={styles.toggleText}>{label}</Text>
    </Pressable>
  );
}

function PrimaryButton({
  title,
  busy,
  disabled,
  secondary,
  onPress,
}: {
  title: string;
  busy?: boolean;
  disabled?: boolean;
  secondary?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondaryButton, (disabled || busy) && styles.disabled]}
    >
      {busy ? <ActivityIndicator color={secondary ? theme.colors.primary : theme.colors.onPrimary} /> : <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{title}</Text>}
    </Pressable>
  );
}

function SmallButton({
  label,
  danger,
  disabled,
  onPress,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.smallButton, danger && styles.smallDanger, disabled && styles.disabled]}>
      <Text style={[styles.smallButtonText, danger && styles.smallDangerText]}>{label}</Text>
    </Pressable>
  );
}

function Feedback({ message, error }: { message: string; error: string }) {
  if (!message && !error) return null;
  return (
    <Text accessibilityRole={error ? 'alert' : 'text'} style={[styles.feedback, error ? styles.feedbackError : styles.feedbackSuccess]}>
      {error || message}
    </Text>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function Centered({ text }: { text: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={theme.colors.primary} />
      <Text>{text}</Text>
    </View>
  );
}

const parseInteger = (value: string) => {
  if (!value.trim()) return undefined;
  const parsed = Number.parseInt(value.replace(/[^0-9-]/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const splitList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const formatRupees = (value?: number) => (value === undefined ? 'Missing' : `₹${value.toLocaleString('en-IN')}`);
const stableKey = (prefix: string) => `${prefix}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
const platformName = () =>
  Platform.OS === 'android' || Platform.OS === 'ios' || Platform.OS === 'web' ? Platform.OS : 'unknown';

const saveStateLabel = (state: SaveState) => {
  switch (state) {
    case 'dirty':
      return 'Saving soon';
    case 'saving':
      return 'Saving';
    case 'saved':
      return 'Saved';
    case 'retry':
      return 'Offline or retry needed';
    case 'conflict':
      return 'Conflict';
    case 'idle':
      return 'Not saved yet';
  }
};

const friendlyMissingField = (key: string) =>
  key
    .replace('location.address.', '')
    .replace('location.', '')
    .replace('cost.', '')
    .replace('details.', '')
    .replace('policies.', '')
    .replace('photos.requiredGuidedSet', 'guided photos')
    .replace('publisherDeclaration', 'publisher declaration')
    .replace('termsAcceptance', 'terms acceptance')
    .replace(/([A-Z])/g, ' $1')
    .replaceAll('.', ' ')
    .toLowerCase();

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm, backgroundColor: theme.colors.background },
  container: { flexGrow: 1, gap: theme.spacing.md, padding: theme.spacing.lg, backgroundColor: theme.colors.background },
  headerRow: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between', gap: theme.spacing.md },
  title: { color: theme.colors.text, fontSize: 28, fontWeight: '700', lineHeight: 34 },
  subtitle: { color: theme.colors.muted, fontSize: 15, lineHeight: 22 },
  progress: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.xs },
  progressDot: { backgroundColor: theme.colors.border, borderRadius: 4, flex: 1, height: 8 },
  progressDotActive: { backgroundColor: theme.colors.primary },
  saveState: { color: theme.colors.muted, fontSize: 12, minWidth: 92, textAlign: 'right' },
  section: { gap: theme.spacing.md },
  sectionTitle: { color: theme.colors.text, fontSize: 20, fontWeight: '700', lineHeight: 26 },
  helper: { color: theme.colors.muted, fontSize: 13, lineHeight: 19 },
  privacyNote: { backgroundColor: '#EFF8FF', borderColor: '#B2DDFF', borderRadius: theme.radius.sm, borderWidth: 1, color: '#175CD3', fontSize: 13, lineHeight: 19, padding: theme.spacing.md },
  field: { gap: theme.spacing.sm },
  label: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  input: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, color: theme.colors.text, fontSize: 16, minHeight: 48, padding: theme.spacing.md },
  inputError: { borderColor: theme.colors.danger },
  multiline: { minHeight: 108, textAlignVertical: 'top' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  choice: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm },
  choiceSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  choiceText: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  choiceTextSelected: { color: theme.colors.onPrimary },
  toggle: { alignItems: 'center', flexDirection: 'row', gap: theme.spacing.sm, minHeight: 48 },
  toggleText: { color: theme.colors.text, flex: 1, fontSize: 15, lineHeight: 21 },
  checkbox: { alignItems: 'center', borderColor: theme.colors.border, borderRadius: 4, borderWidth: 1, height: 24, justifyContent: 'center', width: 24 },
  checkboxSelected: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  checkmark: { color: theme.colors.onPrimary, fontWeight: '700' },
  button: { alignItems: 'center', backgroundColor: theme.colors.primary, borderRadius: theme.radius.sm, justifyContent: 'center', minHeight: 48, paddingHorizontal: theme.spacing.md },
  buttonText: { color: theme.colors.onPrimary, fontSize: 16, fontWeight: '700' },
  secondaryButton: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1 },
  secondaryButtonText: { color: theme.colors.primary, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  footer: { flexDirection: 'row', gap: theme.spacing.sm },
  feedback: { borderRadius: theme.radius.sm, fontSize: 14, lineHeight: 20, padding: theme.spacing.md },
  feedbackError: { backgroundColor: '#FEF3F2', color: theme.colors.danger },
  feedbackSuccess: { backgroundColor: '#ECFDF3', color: '#067647' },
  warningBox: { borderColor: '#FEDF89', borderRadius: theme.radius.sm, borderWidth: 1, gap: theme.spacing.xs, padding: theme.spacing.md },
  recoveryBox: { borderColor: '#FEDF89', borderRadius: theme.radius.sm, borderWidth: 1, gap: theme.spacing.sm, padding: theme.spacing.md },
  warningTitle: { color: '#B54708', fontSize: 14, fontWeight: '700' },
  warning: { color: '#B54708', fontSize: 13, lineHeight: 19 },
  errorText: { color: theme.colors.danger, fontSize: 13 },
  declaration: { color: theme.colors.text, fontSize: 14, lineHeight: 21 },
  summaryRow: { borderBottomColor: theme.colors.border, borderBottomWidth: 1, gap: theme.spacing.xs, paddingBottom: theme.spacing.sm },
  summaryValue: { color: theme.colors.muted, fontSize: 15 },
  mediaRow: { alignItems: 'center', borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, flexDirection: 'row', gap: theme.spacing.sm, padding: theme.spacing.sm },
  mediaThumb: { alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: theme.radius.sm, height: 52, justifyContent: 'center', overflow: 'hidden', width: 52 },
  mediaImage: { height: 52, width: 52 },
  mediaBody: { flex: 1 },
  mediaActions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs, justifyContent: 'flex-end', maxWidth: 132 },
  smallButton: { borderColor: theme.colors.border, borderRadius: theme.radius.sm, borderWidth: 1, paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.xs },
  smallButtonText: { color: theme.colors.primary, fontSize: 12, fontWeight: '700' },
  smallDanger: { borderColor: theme.colors.danger },
  smallDangerText: { color: theme.colors.danger },
  successText: { color: '#067647', fontSize: 14, fontWeight: '700' },
});
