import type {
  AdminListingReviewDecision,
  AdminListingReviewFilters,
  AdminListingReviewReasonCode,
  ListingEditSubmitResult,
  ListingRequiredFieldSource,
  ListingState,
  ListingSubmissionResult,
  PublicListingQuery,
  PublicMapQuery,
} from '@rental/contracts';
import { opaqueId } from '../auth/hash.js';
import type { MediaRepository } from '../media/repository.js';
import { fingerprintForListing, type ListingFingerprintParts } from './fingerprints.js';
import type {
  ListingRepository,
  ListingEditPersistResult,
  ListingEditStoredResult,
  ListingReviewDecisionPersistResult,
  ListingReviewDecisionStoredResult,
  ListingReviewSnapshot,
  StoredAutomatedCheckRun,
  StoredListingAuditEvent,
  StoredPublisherDeclaration,
  StoredReviewDecision,
  ListingSubmissionStoredResult,
  StoredListing,
  StoredInventoryUnit,
  StoredPendingListingRevision,
} from './repository.js';
import { InvalidPublicListingCursorError, InvalidReviewCursorError } from './repository.js';

export class InMemoryListingRepository implements ListingRepository {
  private readonly listings = new Map<string, StoredListing>();
  private readonly submissions = new Map<
    string,
    {
      ownerId: string;
      listingId: string;
      requestFingerprint: string;
      status: 'in_progress' | 'stored';
      result?: ListingSubmissionStoredResult;
    }
  >();
  private readonly edits = new Map<
    string,
    {
      ownerId: string;
      listingId: string;
      requestFingerprint: string;
      status: 'in_progress' | 'stored';
      result?: ListingEditStoredResult;
    }
  >();
  private readonly fingerprints: ListingFingerprintParts[] = [];
  private readonly attempts: { ownerId: string; createdAt: Date }[] = [];
  private readonly declarations = new Map<string, StoredPublisherDeclaration>();
  private readonly checks = new Map<string, StoredAutomatedCheckRun>();
  private readonly decisions: StoredReviewDecision[] = [];
  private readonly audits: StoredListingAuditEvent[] = [];
  private readonly units = new Map<string, StoredInventoryUnit>();
  private readonly reviewIdempotency = new Map<
    string,
    {
      actorId: string;
      listingId: string;
      requestFingerprint: string;
      status: 'in_progress' | 'stored';
      result?: ListingReviewDecisionStoredResult;
    }
  >();

  constructor(private readonly media?: MediaRepository) {}

  async createListing(input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    const listing = { ...input, id: opaqueId(), createdAt: now, updatedAt: now };
    this.listings.set(listing.id, listing);
    this.audits.push({
      id: opaqueId(),
      propertyId: listing.id,
      actorId: listing.ownerId,
      action: 'draft_created',
      toStatus: listing.status,
      version: listing.version,
      reasonCodes: [],
      createdAt: now,
    });
    return listing;
  }

  async findListingById(id: string) {
    return this.listings.get(id) ?? null;
  }

  async findLivePublicListingById(id: string) {
    const listing = this.listings.get(id);
    return listing?.status === 'live' ? listing : null;
  }

  async listPublicListings(input: PublicListingQuery) {
    const filtered = [...this.listings.values()]
      .filter((listing) => listing.status === 'live')
      .filter((listing) => matchesPublicFilters(listing, input))
      .map((listing) => ({ listing, score: relevanceScore(listing, input.q) }))
      .filter((entry) => input.sort !== 'relevance' || !input.q || entry.score > 0)
      .sort((a, b) => comparePublicListings(a, b, input.sort));
    const cursor = input.cursor ? decodePublicCursor(input.cursor) : undefined;
    const page = cursor
      ? filtered.filter((entry) => isAfterPublicCursor(entry, cursor, input.sort))
      : filtered;
    const limited = page.slice(0, input.limit);
    const hasMore = page.length > input.limit;
    const last = limited.at(-1);
    return {
      results: limited.map((entry) => entry.listing),
      ...(hasMore && last ? { nextCursor: encodePublicCursor(last, input.sort) } : {}),
    };
  }

  async listPublicMapListings(input: PublicMapQuery) {
    return [...this.listings.values()]
      .filter((listing) => listing.status === 'live')
      .filter((listing) => Boolean(listing.draft.location?.approximateGeo))
      .filter((listing) => matchesPublicFilters(listing, input))
      .filter((listing) => matchesMapBounds(listing, input))
      .sort((a, b) =>
        comparePublicListings({ listing: a, score: 0 }, { listing: b, score: 0 }, 'newest'),
      )
      .slice(0, input.limit);
  }

  async findListingByCreateIdempotencyKey(ownerId: string, key: string) {
    return (
      [...this.listings.values()].find(
        (listing) => listing.ownerId === ownerId && listing.createIdempotencyKey === key,
      ) ?? null
    );
  }

  async listListingsForOwner(ownerId: string) {
    return [...this.listings.values()]
      .filter((listing) => listing.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async updateListingOperationalState(
    input: Parameters<ListingRepository['updateListingOperationalState']>[0],
  ) {
    const current = this.listings.get(input.listingId);
    if (!current || current.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    const allowed = allowedOwnerOperationStatuses[input.operation];
    if (!(allowed as readonly ListingState[]).includes(current.status)) {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: current.status,
      };
    }
    if (current.version !== input.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }

    const nextStatus = statusForOwnerOperation(input.operation);
    const updatedDraft =
      input.availabilityDate && (input.operation === 'renew' || input.operation === 'republish')
        ? {
            ...current.draft,
            details: { ...current.draft.details, availabilityDate: input.availabilityDate },
          }
        : current.draft;
    const freshness = ownerOperationFreshness({
      current,
      lastConfirmedAt:
        input.operation === 'renew' || input.operation === 'republish'
          ? input.now
          : current.freshness?.lastConfirmedAt,
      nextConfirmationDueAt:
        nextStatus === 'live'
          ? input.nextConfirmationDueAt
          : current.freshness?.nextConfirmationDueAt,
      clearStaleSuppressedAt: input.operation === 'republish',
    });
    const updated: StoredListing = {
      ...current,
      status: nextStatus,
      draft: updatedDraft,
      version: current.version + 1,
      ...(freshness ? { freshness } : {}),
      ...(input.operation === 'republish' || input.operation === 'renew'
        ? { liveAt: current.liveAt ?? input.now }
        : {}),
      updatedAt: input.now,
    };
    this.listings.set(current.id, updated);
    this.audits.push({
      id: opaqueId(),
      propertyId: current.id,
      actorId: input.ownerId,
      action: 'owner_operation_applied',
      fromStatus: current.status,
      toStatus: nextStatus,
      version: updated.version,
      reasonCodes: [input.operation],
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      createdAt: input.now,
    });
    return { ok: true as const, listing: updated };
  }

  async listInventoryUnits(ownerId: string, listingId: string) {
    return [...this.units.values()]
      .filter((unit) => unit.ownerId === ownerId && unit.listingId === listingId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async createInventoryUnit(input: Parameters<ListingRepository['createInventoryUnit']>[0]) {
    const listing = this.listings.get(input.listingId);
    if (!listing || listing.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (!['live', 'paused', 'occupied', 'expired'].includes(listing.status)) {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: listing.status,
      };
    }
    if (listing.version !== input.expectedListingVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: listing.version,
      };
    }
    const now = new Date();
    const unit: StoredInventoryUnit = {
      id: opaqueId(),
      listingId: listing.id,
      ownerId: input.ownerId,
      status: input.unit.status,
      ...(input.unit.roomType ? { roomType: input.unit.roomType } : {}),
      ...(input.unit.occupancy !== undefined ? { occupancy: input.unit.occupancy } : {}),
      ...(input.unit.totalBeds !== undefined ? { totalBeds: input.unit.totalBeds } : {}),
      ...(input.unit.availableBeds !== undefined
        ? { availableBeds: input.unit.availableBeds }
        : {}),
      ...(input.unit.rentOverrideRupees !== undefined
        ? { rentOverrideRupees: input.unit.rentOverrideRupees }
        : {}),
      ...(input.unit.availabilityDate ? { availabilityDate: input.unit.availabilityDate } : {}),
      ...(input.unit.genderPolicy ? { genderPolicy: input.unit.genderPolicy } : {}),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.units.set(unit.id, unit);
    this.audits.push({
      id: opaqueId(),
      propertyId: listing.id,
      actorId: input.ownerId,
      action: 'inventory_unit_created',
      version: listing.version,
      reasonCodes: [],
      createdAt: now,
    });
    return { ok: true as const, unit };
  }

  async updateInventoryUnit(input: Parameters<ListingRepository['updateInventoryUnit']>[0]) {
    const current = this.units.get(input.unitId);
    if (!current || current.ownerId !== input.ownerId || current.listingId !== input.listingId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (current.version !== input.patch.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }
    const now = new Date();
    const updated: StoredInventoryUnit = {
      ...current,
      ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
      ...(input.patch.roomType !== undefined ? { roomType: input.patch.roomType } : {}),
      ...(input.patch.occupancy !== undefined ? { occupancy: input.patch.occupancy } : {}),
      ...(input.patch.totalBeds !== undefined ? { totalBeds: input.patch.totalBeds } : {}),
      ...(input.patch.availableBeds !== undefined
        ? { availableBeds: input.patch.availableBeds }
        : {}),
      ...(input.patch.rentOverrideRupees !== undefined
        ? { rentOverrideRupees: input.patch.rentOverrideRupees }
        : {}),
      ...(input.patch.availabilityDate !== undefined
        ? { availabilityDate: input.patch.availabilityDate }
        : {}),
      ...(input.patch.genderPolicy !== undefined ? { genderPolicy: input.patch.genderPolicy } : {}),
      version: current.version + 1,
      updatedAt: now,
    };
    this.units.set(current.id, updated);
    this.audits.push({
      id: opaqueId(),
      propertyId: current.listingId,
      actorId: input.ownerId,
      action: 'inventory_unit_updated',
      version: updated.version,
      reasonCodes: [],
      createdAt: now,
    });
    return { ok: true as const, unit: updated };
  }

  async deleteInventoryUnit(input: Parameters<ListingRepository['deleteInventoryUnit']>[0]) {
    const current = this.units.get(input.unitId);
    if (!current || current.ownerId !== input.ownerId || current.listingId !== input.listingId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    this.units.delete(input.unitId);
    this.audits.push({
      id: opaqueId(),
      propertyId: current.listingId,
      actorId: input.ownerId,
      action: 'inventory_unit_deleted',
      version: current.version,
      reasonCodes: [],
      createdAt: new Date(),
    });
    return { ok: true as const };
  }

  async suppressStaleListings(input: Parameters<ListingRepository['suppressStaleListings']>[0]) {
    const stale = [...this.listings.values()]
      .filter(
        (listing) =>
          listing.status === 'live' &&
          listing.freshness?.nextConfirmationDueAt &&
          listing.freshness.nextConfirmationDueAt <= input.dueBefore,
      )
      .slice(0, input.limit);
    const updated = stale.map((listing) => {
      const next = {
        ...listing,
        status: 'expired' as const,
        version: listing.version + 1,
        freshness: { ...listing.freshness, staleSuppressedAt: input.now },
        updatedAt: input.now,
      };
      this.listings.set(listing.id, next);
      this.audits.push({
        id: opaqueId(),
        propertyId: listing.id,
        actorId: 'system',
        action: 'stale_suppressed',
        fromStatus: 'live',
        toStatus: 'expired',
        version: next.version,
        reasonCodes: ['availability_confirmation_due'],
        createdAt: input.now,
      });
      return next;
    });
    return updated;
  }

  async updateListingDraft(input: Parameters<ListingRepository['updateListingDraft']>[0]) {
    const current = this.listings.get(input.id);
    if (!current || current.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (current.status !== 'draft') {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: current.status,
      };
    }
    if (current.version !== input.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }

    const updated = {
      ...current,
      category: input.category,
      draft: input.draft,
      version: current.version + 1,
      updatedAt: new Date(),
    };
    this.listings.set(input.id, updated);
    this.audits.push({
      id: opaqueId(),
      propertyId: updated.id,
      actorId: updated.ownerId,
      action: 'draft_autosaved',
      fromStatus: current.status,
      toStatus: updated.status,
      version: updated.version,
      reasonCodes: [],
      createdAt: updated.updatedAt,
    });
    return { ok: true as const, listing: updated };
  }

  async submitListingEdit(
    input: Parameters<ListingRepository['submitListingEdit']>[0],
  ): Promise<ListingEditPersistResult> {
    const existing = this.edits.get(input.idempotencyKey);
    if (existing) {
      if (
        existing.ownerId !== input.ownerId ||
        existing.listingId !== input.listingId ||
        existing.requestFingerprint !== input.requestFingerprint
      ) {
        return { ok: false, reason: 'idempotency_conflict' };
      }
      if (existing.status === 'stored' && existing.result) {
        return { ok: true, stored: existing.result };
      }
      return { ok: false, reason: 'in_progress' };
    }

    this.edits.set(input.idempotencyKey, {
      ownerId: input.ownerId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'in_progress',
    });

    const current = this.listings.get(input.listingId);
    let stored: ListingEditStoredResult;
    if (!current || current.ownerId !== input.ownerId) {
      stored = { ok: false, status: 404, code: 'NOT_FOUND', message: 'Listing was not found' };
    } else if (current.status !== 'live') {
      stored = {
        ok: false,
        status: 409,
        code: 'STATE_CONFLICT',
        message: 'Only live listings can be edited through revision review',
        details: { currentStatus: current.status },
      };
    } else if (current.version !== input.expectedVersion) {
      stored = {
        ok: false,
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Listing has changed since this edit was loaded',
        details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
      };
    } else if (current.pendingRevision?.status === 'manual_review') {
      stored = {
        ok: false,
        status: 409,
        code: 'STATE_CONFLICT',
        message: 'A material edit is already pending review',
        details: { pendingRevisionId: current.pendingRevision.id },
      };
    } else if (
      input.expectedMediaOrderVersion !== undefined &&
      this.media &&
      (await this.media.getListingOrderVersion(current.id, input.ownerId)) !==
        input.expectedMediaOrderVersion
    ) {
      stored = {
        ok: false,
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Listing media changed since this edit was loaded',
        details: { receivedVersion: input.expectedMediaOrderVersion },
      };
    } else if (input.changedFields.length === 0) {
      stored = {
        ok: true,
        status: 200,
        listing: current,
        data: editResult({
          listing: current,
          classification: 'harmless',
          changedFields: [],
          messages: ['No listing fields changed.'],
        }),
      };
    } else if (input.classification === 'harmless') {
      const now = new Date();
      const updated = {
        ...current,
        category: input.category,
        draft: input.draft,
        version: current.version + 1,
        updatedAt: now,
      };
      this.listings.set(current.id, updated);
      this.audits.push({
        id: opaqueId(),
        propertyId: current.id,
        actorId: input.ownerId,
        action: 'edit_revision_applied',
        fromStatus: 'live',
        toStatus: 'live',
        version: updated.version,
        reasonCodes: [],
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        createdAt: now,
      });
      stored = {
        ok: true,
        status: 200,
        listing: updated,
        data: editResult({
          listing: updated,
          classification: 'harmless',
          changedFields: input.changedFields,
          messages: ['Availability changes were applied to the live listing.'],
        }),
      };
    } else {
      const now = new Date();
      const media = (await this.media?.listActiveForListing(current.id, input.ownerId)) ?? [];
      const readyMedia = media.filter((asset) => asset.status === 'ready');
      const proposal: StoredListing = {
        ...current,
        category: input.category,
        draft: input.draft,
      };
      const priorAttempts = this.attempts.filter(
        (attempt) =>
          attempt.ownerId === input.ownerId &&
          attempt.createdAt.getTime() >= now.getTime() - 60 * 60 * 1000,
      ).length;
      this.attempts.push({ ownerId: input.ownerId, createdAt: now });
      const listingForCheck = {
        ...toRequiredFieldSource(proposal, {
          publisherDeclarationAccepted: true,
          termsAccepted: true,
          guidedPhotoLabels: readyMedia
            .map((asset) => asset.guidedLabel)
            .filter(Boolean) as string[],
        }),
        id: current.id,
        ownerId: current.ownerId,
        version: current.version,
        status: current.status,
      };
      const mediaForCheck = readyMedia.map((asset) => ({
        id: asset.id,
        ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
      }));
      const preliminaryCheck = await input.checkProvider.run({
        listing: listingForCheck,
        media: mediaForCheck,
        duplicateSignals: {
          exactFingerprintMatches: 0,
          recentSubmissionAttemptsLastHour: priorAttempts,
        },
      });
      let exactFingerprintMatches = 0;
      let previousFingerprint: ListingFingerprintParts | undefined;
      let proposedFingerprint: ListingFingerprintParts | undefined;
      if (preliminaryCheck.decision !== 'changes_required') {
        const fingerprint = fingerprintForListing(proposal, now, input.fingerprintPepper);
        proposedFingerprint = fingerprint;
        exactFingerprintMatches = this.fingerprints.filter(
          (storedFingerprint) =>
            storedFingerprint.listingId !== current.id &&
            storedFingerprint.normalizedAddressHash === fingerprint.normalizedAddressHash &&
            storedFingerprint.contentFingerprintHash === fingerprint.contentFingerprintHash &&
            storedFingerprint.unitFingerprintHash === fingerprint.unitFingerprintHash,
        ).length;
        if (exactFingerprintMatches === 0) {
          const existingIndex = this.fingerprints.findIndex(
            (storedFingerprint) => storedFingerprint.listingId === current.id,
          );
          if (existingIndex >= 0) {
            previousFingerprint = this.fingerprints[existingIndex];
            this.fingerprints[existingIndex] = fingerprint;
          } else {
            this.fingerprints.push(fingerprint);
          }
        }
      }
      const check =
        preliminaryCheck.decision === 'changes_required'
          ? preliminaryCheck
          : await input.checkProvider.run({
              listing: listingForCheck,
              media: mediaForCheck,
              duplicateSignals: {
                exactFingerprintMatches,
                recentSubmissionAttemptsLastHour: priorAttempts,
              },
            });
      const revisionId = opaqueId();
      const checkRunId = opaqueId();
      this.checks.set(checkRunId, {
        id: checkRunId,
        runId: checkRunId,
        propertyId: current.id,
        triggeredBy: input.ownerId,
        trigger: 'edit',
        revisionId,
        result: check.decision,
        reasonCodes: check.reasonCodes,
        messages: check.messages,
        createdAt: now,
      });
      const revision: StoredPendingListingRevision = {
        id: revisionId,
        status:
          check.decision === 'passed_publish'
            ? 'automated_check'
            : check.decision === 'manual_review'
              ? 'manual_review'
              : 'changes_required',
        draft: input.draft,
        category: input.category,
        baseVersion: current.version,
        revisionVersion: 1,
        changedFields: input.changedFields,
        automatedCheckRunId: checkRunId,
        checkResult: check.decision,
        reasonCodes: check.reasonCodes,
        messages: check.messages,
        ...(proposedFingerprint ? { proposedFingerprint } : {}),
        ...(previousFingerprint ? { previousFingerprint } : {}),
        submittedAt: now,
        updatedAt: now,
      };
      const applied = check.decision === 'passed_publish';
      const updated = applied
        ? {
            ...current,
            category: input.category,
            draft: input.draft,
            version: current.version + 1,
            latestAutomatedCheckRunId: checkRunId,
            updatedAt: now,
          }
        : {
            ...current,
            pendingRevision: revision,
            latestAutomatedCheckRunId: checkRunId,
            version: current.version + 1,
            updatedAt: now,
          };
      this.listings.set(current.id, updated);
      this.audits.push({
        id: opaqueId(),
        propertyId: current.id,
        actorId: input.ownerId,
        action: applied ? 'edit_revision_applied' : 'edit_revision_created',
        fromStatus: 'live',
        toStatus: applied ? 'live' : revision.status,
        version: updated.version,
        reasonCodes: check.reasonCodes,
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        createdAt: now,
      });
      stored = {
        ok: true,
        status: 200,
        listing: updated,
        data: editResult({
          listing: updated,
          classification: 'material',
          changedFields: input.changedFields,
          ...(applied ? {} : { pendingRevision: revision }),
          checkRunId,
          reasonCodes: check.reasonCodes,
          messages: applied
            ? ['Material edit passed automated checks and is now live.']
            : check.messages,
        }),
      };
    }

    this.edits.set(input.idempotencyKey, {
      ownerId: input.ownerId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'stored',
      result: stored,
    });
    return { ok: true, stored };
  }

  async cancelPendingListingRevision(
    input: Parameters<ListingRepository['cancelPendingListingRevision']>[0],
  ) {
    const current = this.listings.get(input.listingId);
    if (!current || current.ownerId !== input.ownerId) {
      return { ok: false as const, reason: 'not_found_or_forbidden' as const };
    }
    if (!current.pendingRevision || current.pendingRevision.status !== 'manual_review') {
      return {
        ok: false as const,
        reason: 'invalid_state' as const,
        currentStatus: current.pendingRevision?.status ?? current.status,
      };
    }
    if (current.version !== input.expectedVersion) {
      return {
        ok: false as const,
        reason: 'version_conflict' as const,
        currentVersion: current.version,
      };
    }
    const now = new Date();
    const { pendingRevision, ...withoutPending } = current;
    this.restorePreviousFingerprint(pendingRevision);
    const updated = { ...withoutPending, version: current.version + 1, updatedAt: now };
    this.listings.set(current.id, updated);
    this.audits.push({
      id: opaqueId(),
      propertyId: current.id,
      actorId: input.ownerId,
      action: 'edit_revision_cancelled',
      fromStatus: 'manual_review',
      toStatus: 'live',
      version: updated.version,
      reasonCodes: [],
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      createdAt: now,
    });
    return { ok: true as const, listing: updated };
  }

  async submitListing(input: Parameters<ListingRepository['submitListing']>[0]) {
    const existing = this.submissions.get(input.idempotencyKey);
    if (existing) {
      if (
        existing.ownerId !== input.ownerId ||
        existing.listingId !== input.listingId ||
        existing.requestFingerprint !== input.requestFingerprint
      ) {
        return { ok: false as const, reason: 'idempotency_conflict' as const };
      }
      if (existing.status === 'stored' && existing.result) {
        return { ok: true as const, stored: existing.result };
      }
      return { ok: false as const, reason: 'in_progress' as const };
    }

    const current = this.listings.get(input.listingId);
    let stored: ListingSubmissionStoredResult;
    if (!current || current.ownerId !== input.ownerId) {
      stored = {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        message: 'Listing was not found',
      };
    } else if (current.status !== 'draft') {
      stored = {
        ok: false,
        status: 409,
        code: 'STATE_CONFLICT',
        message: 'Only draft listings can be submitted',
        details: { currentStatus: current.status },
      };
    } else if (current.version !== input.expectedVersion) {
      stored = {
        ok: false,
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Listing draft has changed since this version was loaded',
        details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
      };
    } else {
      this.submissions.set(input.idempotencyKey, {
        ownerId: input.ownerId,
        listingId: input.listingId,
        requestFingerprint: input.requestFingerprint,
        status: 'in_progress',
      });
      const now = input.declaration.acceptedAt;
      const media = (await this.media?.listActiveForListing(current.id, input.ownerId)) ?? [];
      const readyMedia = media.filter((asset) => asset.status === 'ready');
      const priorAttempts = this.attempts.filter(
        (attempt) =>
          attempt.ownerId === input.ownerId &&
          attempt.createdAt.getTime() >= now.getTime() - 60 * 60 * 1000,
      ).length;
      this.attempts.push({ ownerId: input.ownerId, createdAt: now });
      const listingForCheck = {
        ...toRequiredFieldSource(current, {
          publisherDeclarationAccepted: true,
          termsAccepted: true,
          guidedPhotoLabels: readyMedia
            .map((asset) => asset.guidedLabel)
            .filter(Boolean) as string[],
        }),
        id: current.id,
        ownerId: current.ownerId,
        version: current.version,
        status: current.status,
      };
      const mediaForCheck = readyMedia.map((asset) => ({
        id: asset.id,
        ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
        width: asset.width,
        height: asset.height,
        bytes: asset.bytes,
      }));
      const preliminaryCheck = await input.checkProvider.run({
        listing: listingForCheck,
        media: mediaForCheck,
        duplicateSignals: {
          exactFingerprintMatches: 0,
          recentSubmissionAttemptsLastHour: priorAttempts,
        },
      });
      let exactFingerprintMatches = 0;
      if (preliminaryCheck.decision !== 'changes_required') {
        const fingerprint = fingerprintForListing(current, now, input.fingerprintPepper);
        exactFingerprintMatches = this.fingerprints.filter(
          (storedFingerprint) =>
            storedFingerprint.listingId !== current.id &&
            storedFingerprint.normalizedAddressHash === fingerprint.normalizedAddressHash &&
            storedFingerprint.contentFingerprintHash === fingerprint.contentFingerprintHash &&
            storedFingerprint.unitFingerprintHash === fingerprint.unitFingerprintHash,
        ).length;
        if (
          !this.fingerprints.some((storedFingerprint) => storedFingerprint.listingId === current.id)
        ) {
          this.fingerprints.push(fingerprint);
        }
      }
      const check =
        preliminaryCheck.decision === 'changes_required'
          ? preliminaryCheck
          : await input.checkProvider.run({
              listing: listingForCheck,
              media: mediaForCheck,
              duplicateSignals: {
                exactFingerprintMatches,
                recentSubmissionAttemptsLastHour: priorAttempts,
              },
            });
      const finalStatus: Extract<ListingState, 'draft' | 'live' | 'manual_review'> =
        check.decision === 'passed_publish'
          ? 'live'
          : check.decision === 'manual_review'
            ? 'manual_review'
            : 'draft';
      const checkRunId = opaqueId();
      const result: ListingSubmissionResult = {
        listingId: current.id,
        status: finalStatus,
        version: finalStatus === 'draft' ? current.version : current.version + 1,
        manualReviewRequired: finalStatus === 'manual_review',
        reasonCodes: check.reasonCodes,
        messages: check.messages,
        checkRunId,
        submittedAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      stored =
        finalStatus === 'draft'
          ? {
              ok: false,
              status: 400,
              code: 'VALIDATION_FAILED',
              message: 'Listing requires changes before submission',
              details: result,
            }
          : { ok: true, status: 200, data: result };

      if (stored.ok) {
        const declarationId = opaqueId();
        this.declarations.set(declarationId, {
          id: declarationId,
          ...input.declaration,
          propertyId: current.id,
          publisherRole: current.publisherRole,
          declaredNoBrokerage: current.draft.zeroBrokerageClaimed === true,
        });
        this.checks.set(checkRunId, {
          id: checkRunId,
          runId: checkRunId,
          propertyId: current.id,
          triggeredBy: current.ownerId,
          trigger: 'submit',
          result: check.decision,
          reasonCodes: check.reasonCodes,
          messages: check.messages,
          createdAt: now,
        });
        this.audits.push(
          {
            id: opaqueId(),
            propertyId: current.id,
            actorId: current.ownerId,
            action: 'publisher_declaration_recorded',
            fromStatus: 'draft',
            toStatus: 'draft',
            version: current.version,
            reasonCodes: [],
            ...(input.correlationId ? { correlationId: input.correlationId } : {}),
            createdAt: now,
          },
          {
            id: opaqueId(),
            propertyId: current.id,
            actorId: current.ownerId,
            action: 'automated_check_completed',
            fromStatus: 'draft',
            toStatus: 'automated_check',
            version: current.version,
            reasonCodes: check.reasonCodes,
            ...(input.correlationId ? { correlationId: input.correlationId } : {}),
            createdAt: now,
          },
        );
        const updated = {
          ...current,
          status: finalStatus,
          version: current.version + 1,
          declarationId,
          latestAutomatedCheckRunId: checkRunId,
          submittedAt: now,
          ...(finalStatus === 'live' ? { liveAt: now } : {}),
          updatedAt: now,
        };
        this.listings.set(input.listingId, updated);
        this.audits.push(
          {
            id: opaqueId(),
            propertyId: current.id,
            actorId: current.ownerId,
            action: 'state_transitioned',
            fromStatus: 'draft',
            toStatus: 'automated_check',
            version: current.version,
            reasonCodes: check.reasonCodes,
            ...(input.correlationId ? { correlationId: input.correlationId } : {}),
            createdAt: now,
          },
          {
            id: opaqueId(),
            propertyId: current.id,
            actorId: current.ownerId,
            action: 'state_transitioned',
            fromStatus: 'automated_check',
            toStatus: updated.status,
            version: updated.version,
            reasonCodes: check.reasonCodes,
            ...(input.correlationId ? { correlationId: input.correlationId } : {}),
            createdAt: now,
          },
        );
        stored = {
          ...stored,
          data: {
            ...stored.data,
            status: updated.status,
            version: updated.version,
            updatedAt: updated.updatedAt.toISOString(),
          },
        };
      }
    }

    if (stored.ok || stored.code !== 'VALIDATION_FAILED') {
      this.submissions.set(input.idempotencyKey, {
        ownerId: input.ownerId,
        listingId: input.listingId,
        requestFingerprint: input.requestFingerprint,
        status: 'stored',
        result: stored,
      });
    } else {
      this.submissions.delete(input.idempotencyKey);
    }
    return { ok: true as const, stored };
  }

  async listReviewQueue(input: AdminListingReviewFilters) {
    const reasonListingIds = input.reasonCode
      ? new Set(
          [...this.listings.values()]
            .filter((listing) => {
              if (!listing.latestAutomatedCheckRunId) return false;
              const latest = this.checks.get(listing.latestAutomatedCheckRunId);
              return latest?.reasonCodes.includes(input.reasonCode!) === true;
            })
            .map((listing) => listing.id),
        )
      : undefined;
    const sorted = [...this.listings.values()]
      .filter(
        (listing) =>
          (listing.status === 'manual_review' ||
            listing.pendingRevision?.status === 'manual_review') &&
          (!input.category ||
            listing.category === input.category ||
            listing.pendingRevision?.category === input.category) &&
          (!reasonListingIds || reasonListingIds.has(listing.id)),
      )
      .sort((a, b) => compareForReviewQueue(a, b, input.order));
    const after = input.cursor ? decodeReviewCursor(input.cursor) : undefined;
    const page = after
      ? sorted.filter((listing) => isAfterReviewCursor(listing, after, input.order))
      : sorted;
    const limited = page.slice(0, input.limit);
    const hasMore = page.length > input.limit;
    const cursorListing = limited.at(-1);
    return {
      results: limited.map((listing) => this.snapshotFor(listing)),
      ...(hasMore && cursorListing ? { nextCursor: encodeReviewCursor(cursorListing) } : {}),
    };
  }

  async getReviewSnapshot(listingId: string) {
    const listing = this.listings.get(listingId);
    return listing ? this.snapshotFor(listing) : null;
  }

  async decideListingReview(input: {
    actorId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
    decision: AdminListingReviewDecision;
    reasonCode: AdminListingReviewReasonCode;
    note?: string;
    expectedVersion: number;
    correlationId?: string;
  }): Promise<ListingReviewDecisionPersistResult> {
    const existing = this.reviewIdempotency.get(input.idempotencyKey);
    if (existing) {
      if (
        existing.actorId !== input.actorId ||
        existing.listingId !== input.listingId ||
        existing.requestFingerprint !== input.requestFingerprint
      ) {
        return { ok: false, reason: 'idempotency_conflict' };
      }
      if (existing.status === 'stored' && existing.result) {
        return { ok: true, stored: existing.result };
      }
      return { ok: false, reason: 'in_progress' };
    }

    this.reviewIdempotency.set(input.idempotencyKey, {
      actorId: input.actorId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'in_progress',
    });

    const current = this.listings.get(input.listingId);
    let stored: ListingReviewDecisionStoredResult;
    if (!current) {
      stored = { ok: false, status: 404, code: 'NOT_FOUND', message: 'Listing was not found' };
    } else if (
      current.status !== 'manual_review' &&
      current.pendingRevision?.status !== 'manual_review'
    ) {
      stored = {
        ok: false,
        status: 409,
        code: 'STATE_CONFLICT',
        message:
          'Only listings or revisions awaiting manual review can receive moderation decisions',
        details: { currentStatus: current.status },
      };
    } else if (current.version !== input.expectedVersion) {
      stored = {
        ok: false,
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Listing has changed since this review was loaded',
        details: { expectedVersion: current.version, receivedVersion: input.expectedVersion },
      };
    } else {
      const now = new Date();
      const toStatus = statusForDecision(input.decision);
      const isMaterialEditReview = current.status === 'live' && current.pendingRevision;
      if (isMaterialEditReview) {
        if (input.decision === 'approve') {
          this.applyApprovedFingerprint(current.pendingRevision!);
        } else {
          this.restorePreviousFingerprint(current.pendingRevision!);
        }
      }
      const nextPendingRevision =
        isMaterialEditReview && input.decision !== 'approve'
          ? {
              ...current.pendingRevision!,
              status:
                toStatus === 'changes_required'
                  ? ('changes_required' as const)
                  : ('rejected' as const),
              revisionVersion: current.pendingRevision!.revisionVersion + 1,
              updatedAt: now,
            }
          : undefined;
      const updated = isMaterialEditReview
        ? input.decision === 'approve'
          ? withoutPendingRevision({
              ...current,
              category: current.pendingRevision!.category,
              draft: current.pendingRevision!.draft,
              status: 'live' as const,
              version: current.version + 1,
              liveAt: current.liveAt ?? now,
              updatedAt: now,
            })
          : {
              ...current,
              pendingRevision: nextPendingRevision!,
              status: 'live' as const,
              version: current.version + 1,
              liveAt: current.liveAt ?? now,
              updatedAt: now,
            }
        : {
            ...current,
            status: toStatus,
            version: current.version + 1,
            ...(toStatus === 'live' ? { liveAt: now } : {}),
            updatedAt: now,
          };
      const decision: StoredReviewDecision = {
        id: opaqueId(),
        targetId: current.id,
        reviewerId: input.actorId,
        decision: input.decision,
        fromStatus: isMaterialEditReview ? 'manual_review' : current.status,
        toStatus,
        reasonCode: input.reasonCode,
        ...(input.note ? { note: input.note } : {}),
        listingVersion: updated.version,
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        createdAt: now,
      };
      this.listings.set(current.id, updated);
      this.decisions.push(decision);
      this.audits.push({
        id: opaqueId(),
        propertyId: current.id,
        actorId: input.actorId,
        action:
          isMaterialEditReview && input.decision === 'approve'
            ? 'edit_revision_applied'
            : 'moderation_decision_applied',
        fromStatus: isMaterialEditReview ? 'manual_review' : current.status,
        toStatus,
        version: updated.version,
        reasonCodes: [input.reasonCode],
        ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        createdAt: now,
      });
      stored = { ok: true, status: 200, decision, listing: updated };
    }

    this.reviewIdempotency.set(input.idempotencyKey, {
      actorId: input.actorId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'stored',
      result: stored,
    });
    return { ok: true, stored };
  }

  setListingStatusForTest(id: string, status: StoredListing['status']) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    this.listings.set(id, { ...current, status });
  }

  setListingSubmittedAtForTest(id: string, submittedAt: Date) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    this.listings.set(id, { ...current, submittedAt, updatedAt: submittedAt });
  }

  addHistoricalAutomatedCheckForTest(input: {
    listingId: string;
    reasonCodes: StoredAutomatedCheckRun['reasonCodes'];
  }) {
    const current = this.listings.get(input.listingId);
    if (!current) throw new Error('Listing not found');
    const id = opaqueId();
    this.checks.set(id, {
      id,
      runId: id,
      propertyId: input.listingId,
      triggeredBy: current.ownerId,
      trigger: 'submit',
      result: 'manual_review',
      reasonCodes: input.reasonCodes,
      messages: input.reasonCodes,
      createdAt: new Date((current.submittedAt ?? current.updatedAt).getTime() - 60_000),
    });
    return id;
  }

  addInProgressReviewDecisionForTest(input: {
    actorId: string;
    listingId: string;
    idempotencyKey: string;
    requestFingerprint: string;
  }) {
    this.reviewIdempotency.set(input.idempotencyKey, {
      actorId: input.actorId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'in_progress',
    });
  }

  listAuditEventsForTest(listingId: string) {
    return this.audits.filter((event) => event.propertyId === listingId);
  }

  private snapshotFor(listing: StoredListing): ListingReviewSnapshot {
    return {
      listing,
      ...(listing.declarationId && this.declarations.has(listing.declarationId)
        ? { declaration: this.declarations.get(listing.declarationId)! }
        : {}),
      ...(listing.latestAutomatedCheckRunId && this.checks.has(listing.latestAutomatedCheckRunId)
        ? { latestCheck: this.checks.get(listing.latestAutomatedCheckRunId)! }
        : {}),
      decisions: this.decisions
        .filter((decision) => decision.targetId === listing.id)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      auditEvents: this.audits
        .filter((event) => event.propertyId === listing.id)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    };
  }

  private restorePreviousFingerprint(revision: StoredPendingListingRevision) {
    if (!revision.previousFingerprint) return;
    const existingIndex = this.fingerprints.findIndex(
      (storedFingerprint) =>
        storedFingerprint.listingId === revision.previousFingerprint!.listingId,
    );
    if (existingIndex >= 0) {
      this.fingerprints[existingIndex] = revision.previousFingerprint;
    } else {
      this.fingerprints.push(revision.previousFingerprint);
    }
  }

  private applyApprovedFingerprint(revision: StoredPendingListingRevision) {
    if (!revision.proposedFingerprint) return;
    const duplicateIndex = this.fingerprints.findIndex(
      (storedFingerprint) =>
        storedFingerprint.listingId !== revision.proposedFingerprint!.listingId &&
        storedFingerprint.normalizedAddressHash ===
          revision.proposedFingerprint!.normalizedAddressHash &&
        storedFingerprint.contentFingerprintHash ===
          revision.proposedFingerprint!.contentFingerprintHash &&
        storedFingerprint.unitFingerprintHash === revision.proposedFingerprint!.unitFingerprintHash,
    );
    const currentIndex = this.fingerprints.findIndex(
      (storedFingerprint) =>
        storedFingerprint.listingId === revision.proposedFingerprint!.listingId,
    );
    if (duplicateIndex >= 0) {
      if (currentIndex >= 0) this.fingerprints.splice(currentIndex, 1);
      return;
    }
    if (currentIndex >= 0) {
      this.fingerprints[currentIndex] = revision.proposedFingerprint;
    } else {
      this.fingerprints.push(revision.proposedFingerprint);
    }
  }
}

const statusForDecision = (decision: AdminListingReviewDecision): ListingState => {
  if (decision === 'approve') return 'live';
  if (decision === 'request_changes') return 'changes_required';
  return 'rejected';
};

const allowedOwnerOperationStatuses = {
  pause: ['live'],
  renew: ['live', 'expired'],
  mark_rented: ['live', 'paused', 'expired'],
  republish: ['paused', 'occupied', 'expired'],
} as const satisfies Record<string, readonly ListingState[]>;

const statusForOwnerOperation = (
  operation: Parameters<ListingRepository['updateListingOperationalState']>[0]['operation'],
): ListingState => {
  if (operation === 'pause') return 'paused';
  if (operation === 'mark_rented') return 'occupied';
  return 'live';
};

const ownerOperationFreshness = (input: {
  current: StoredListing;
  lastConfirmedAt?: Date | undefined;
  nextConfirmationDueAt?: Date | undefined;
  clearStaleSuppressedAt: boolean;
}): StoredListing['freshness'] => ({
  ...(input.lastConfirmedAt ? { lastConfirmedAt: input.lastConfirmedAt } : {}),
  ...(input.nextConfirmationDueAt ? { nextConfirmationDueAt: input.nextConfirmationDueAt } : {}),
  ...(!input.clearStaleSuppressedAt && input.current.freshness?.staleSuppressedAt
    ? { staleSuppressedAt: input.current.freshness.staleSuppressedAt }
    : {}),
});

const editResult = (input: {
  listing: StoredListing;
  classification: ListingEditSubmitResult['classification'];
  changedFields: ListingEditSubmitResult['changedFields'];
  pendingRevision?: StoredPendingListingRevision;
  checkRunId?: string;
  reasonCodes?: ListingEditSubmitResult['reasonCodes'];
  messages: string[];
}): ListingEditSubmitResult => ({
  listingId: input.listing.id,
  classification: input.classification,
  status: input.listing.status,
  version: input.listing.version,
  manualReviewRequired: input.pendingRevision?.status === 'manual_review',
  changedFields: input.changedFields,
  ...(input.pendingRevision
    ? {
        pendingRevision: {
          id: input.pendingRevision.id,
          status: input.pendingRevision.status,
          baseVersion: input.pendingRevision.baseVersion,
          revisionVersion: input.pendingRevision.revisionVersion,
          changedFields: input.pendingRevision.changedFields,
          manualReviewRequired: input.pendingRevision.status === 'manual_review',
          reasonCodes: input.pendingRevision.reasonCodes,
          messages: input.pendingRevision.messages,
          submittedAt: input.pendingRevision.submittedAt.toISOString(),
          updatedAt: input.pendingRevision.updatedAt.toISOString(),
        },
      }
    : {}),
  reasonCodes: input.reasonCodes ?? [],
  messages: input.messages,
  ...(input.checkRunId ? { checkRunId: input.checkRunId } : {}),
  updatedAt: input.listing.updatedAt.toISOString(),
});

const withoutPendingRevision = (listing: StoredListing): StoredListing => {
  const { pendingRevision, ...rest } = listing;
  void pendingRevision;
  return rest;
};

const compareForReviewQueue = (
  a: StoredListing,
  b: StoredListing,
  order: AdminListingReviewFilters['order'],
) => {
  const timeA = reviewSubmittedAt(a).getTime();
  const timeB = reviewSubmittedAt(b).getTime();
  const time = order === 'oldest' ? timeA - timeB : timeB - timeA;
  return time || a.id.localeCompare(b.id) * (order === 'oldest' ? 1 : -1);
};

const encodeReviewCursor = (listing: StoredListing) =>
  Buffer.from(
    JSON.stringify({ submittedAt: reviewSubmittedAt(listing).toISOString(), id: listing.id }),
    'utf8',
  ).toString('base64url');

const decodeReviewCursor = (cursor: string): { submittedAt: string; id: string } | undefined => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      submittedAt?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed.submittedAt === 'string' &&
      Number.isFinite(Date.parse(parsed.submittedAt)) &&
      typeof parsed.id === 'string' &&
      /^[A-Za-z0-9._:-]+$/.test(parsed.id)
    ) {
      return { submittedAt: parsed.submittedAt, id: parsed.id };
    }
  } catch {
    throw new InvalidReviewCursorError();
  }
  throw new InvalidReviewCursorError();
};

const isAfterReviewCursor = (
  listing: StoredListing,
  cursor: { submittedAt: string; id: string },
  order: AdminListingReviewFilters['order'],
) => {
  const value = reviewSubmittedAt(listing).toISOString();
  if (order === 'oldest') {
    return value > cursor.submittedAt || (value === cursor.submittedAt && listing.id > cursor.id);
  }
  return value < cursor.submittedAt || (value === cursor.submittedAt && listing.id < cursor.id);
};

const reviewSubmittedAt = (listing: StoredListing) =>
  listing.pendingRevision?.status === 'manual_review'
    ? listing.pendingRevision.submittedAt
    : (listing.submittedAt ?? listing.updatedAt);

const toRequiredFieldSource = (
  listing: StoredListing,
  overrides: Partial<ListingRequiredFieldSource> = {},
): ListingRequiredFieldSource => {
  const draft = listing.draft ?? {};
  const source: ListingRequiredFieldSource = {
    category: listing.category,
    publisherRole: listing.publisherRole,
    ...overrides,
  };
  if (draft.title !== undefined) source.title = draft.title;
  if (draft.location !== undefined) source.location = draft.location;
  if (draft.cost !== undefined) source.cost = draft.cost;
  if (draft.details !== undefined) source.details = draft.details;
  if (draft.policies !== undefined) source.policies = draft.policies;
  if (draft.amenities !== undefined) source.amenities = draft.amenities;
  if (draft.zeroBrokerageClaimed !== undefined) {
    source.zeroBrokerageClaimed = draft.zeroBrokerageClaimed;
  }
  return source;
};

type PublicSortEntry = { listing: StoredListing; score: number };

const matchesPublicFilters = (
  listing: StoredListing,
  input: Partial<PublicListingQuery & PublicMapQuery>,
) => {
  const draft = listing.draft;
  const address = draft.location?.address;
  if (input.city && normalize(address?.city) !== normalize(input.city)) return false;
  if (input.locality && normalize(address?.locality) !== normalize(input.locality)) return false;
  if (input.state && normalize(address?.state) !== normalize(input.state)) return false;
  if (input.category && listing.category !== input.category) return false;
  const rent = draft.cost?.baseRentRupees;
  if (input.minRent !== undefined && (rent === undefined || rent < input.minRent)) return false;
  if (input.maxRent !== undefined && (rent === undefined || rent > input.maxRent)) return false;
  if (input.amenities?.length && !containsAll(draft.amenities, input.amenities)) return false;
  if (input.furnishing && draft.details?.furnishing !== input.furnishing) return false;
  if (
    input.tenantPreference?.length &&
    !containsAny(draft.policies?.tenantPreference, input.tenantPreference)
  ) {
    return false;
  }
  if (
    input.availableOnOrBefore &&
    (!draft.details?.availabilityDate ||
      Date.parse(draft.details.availabilityDate) > Date.parse(input.availableOnOrBefore))
  ) {
    return false;
  }
  if (input.bhk !== undefined && draft.details?.bhk !== input.bhk) return false;
  if (
    input.minAvailableBeds !== undefined &&
    (draft.details?.availableBeds === undefined ||
      draft.details.availableBeds < input.minAvailableBeds)
  ) {
    return false;
  }
  if (input.roomAvailable !== undefined && draft.details?.roomAvailable !== input.roomAvailable) {
    return false;
  }
  if (input.bedAvailable !== undefined && draft.details?.bedAvailable !== input.bedAvailable) {
    return false;
  }
  if (input.unitAvailable !== undefined && draft.details?.unitAvailable !== input.unitAvailable) {
    return false;
  }
  if (input.publisherType && publisherTypeFor(listing) !== input.publisherType) return false;
  if (input.zeroBrokerageOnly && draft.zeroBrokerageClaimed !== true) return false;
  if (input.q && relevanceScore(listing, input.q) <= 0) return false;
  return true;
};

const matchesMapBounds = (listing: StoredListing, input: PublicMapQuery) => {
  const point = listing.draft.location?.approximateGeo;
  if (!point) return false;
  if (
    input.north !== undefined &&
    input.south !== undefined &&
    input.east !== undefined &&
    input.west !== undefined
  ) {
    const latitudeOk = point.latitude <= input.north && point.latitude >= input.south;
    const longitudeOk =
      input.west <= input.east
        ? point.longitude >= input.west && point.longitude <= input.east
        : point.longitude >= input.west || point.longitude <= input.east;
    if (!latitudeOk || !longitudeOk) return false;
  }
  if (
    input.latitude !== undefined &&
    input.longitude !== undefined &&
    input.radiusKm !== undefined &&
    distanceKm(input.latitude, input.longitude, point.latitude, point.longitude) > input.radiusKm
  ) {
    return false;
  }
  return true;
};

const relevanceScore = (listing: StoredListing, query: string | undefined) => {
  if (!query) return 0;
  const haystack = [
    listing.draft.title,
    listing.draft.description,
    listing.draft.location?.publicLocationLabel,
    listing.draft.location?.address?.city,
    listing.draft.location?.address?.locality,
    ...(listing.draft.amenities ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .reduce((score, token) => score + (haystack.includes(token) ? 1 : 0), 0);
};

const comparePublicListings = (
  a: PublicSortEntry,
  b: PublicSortEntry,
  order: PublicListingQuery['sort'],
) => {
  if (order === 'relevance') {
    const score = b.score - a.score;
    if (score !== 0) return score;
  }
  const timeA = publicSortDate(a.listing).getTime();
  const timeB = publicSortDate(b.listing).getTime();
  const time = order === 'oldest' ? timeA - timeB : timeB - timeA;
  return time || a.listing.id.localeCompare(b.listing.id) * (order === 'oldest' ? 1 : -1);
};

const publicSortDate = (listing: StoredListing) =>
  listing.updatedAt ?? listing.liveAt ?? listing.createdAt;

const encodePublicCursor = (entry: PublicSortEntry, sort: PublicListingQuery['sort']) =>
  Buffer.from(
    JSON.stringify({
      v: 1,
      sort,
      updatedAt: publicSortDate(entry.listing).toISOString(),
      id: entry.listing.id,
      score: entry.score,
    }),
    'utf8',
  ).toString('base64url');

const decodePublicCursor = (
  cursor: string,
): { sort: PublicListingQuery['sort']; updatedAt: string; id: string; score: number } => {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      v?: unknown;
      sort?: unknown;
      updatedAt?: unknown;
      id?: unknown;
      score?: unknown;
    };
    if (
      parsed.v === 1 &&
      (parsed.sort === 'newest' || parsed.sort === 'oldest' || parsed.sort === 'relevance') &&
      typeof parsed.updatedAt === 'string' &&
      Number.isFinite(Date.parse(parsed.updatedAt)) &&
      typeof parsed.id === 'string' &&
      /^[A-Za-z0-9._:-]+$/.test(parsed.id) &&
      typeof parsed.score === 'number'
    ) {
      return {
        sort: parsed.sort,
        updatedAt: parsed.updatedAt,
        id: parsed.id,
        score: parsed.score,
      };
    }
  } catch {
    throw new InvalidPublicListingCursorError();
  }
  throw new InvalidPublicListingCursorError();
};

const isAfterPublicCursor = (
  entry: PublicSortEntry,
  cursor: ReturnType<typeof decodePublicCursor>,
  order: PublicListingQuery['sort'],
) => {
  if (cursor.sort !== order) throw new InvalidPublicListingCursorError();
  if (order === 'relevance' && entry.score !== cursor.score) return entry.score < cursor.score;
  const value = publicSortDate(entry.listing).toISOString();
  if (order === 'oldest') {
    return value > cursor.updatedAt || (value === cursor.updatedAt && entry.listing.id > cursor.id);
  }
  return value < cursor.updatedAt || (value === cursor.updatedAt && entry.listing.id < cursor.id);
};

const publisherTypeFor = (listing: StoredListing) =>
  listing.publisherRole === 'pg_manager' ? 'pg_manager' : 'owner';

const normalize = (value: string | undefined) => value?.trim().toLowerCase();

const containsAll = (values: string[] | undefined, expected: string[]) => {
  const normalized = new Set((values ?? []).map((value) => normalize(value)));
  return expected.every((value) => normalized.has(normalize(value)));
};

const containsAny = (values: string[] | undefined, expected: string[]) => {
  const normalized = new Set((values ?? []).map((value) => normalize(value)));
  return expected.some((value) => normalized.has(normalize(value)));
};

const distanceKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const radius = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
