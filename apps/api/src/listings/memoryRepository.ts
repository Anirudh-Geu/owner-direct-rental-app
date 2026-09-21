import type {
  AdminListingReviewDecision,
  AdminListingReviewFilters,
  AdminListingReviewReasonCode,
  ListingRequiredFieldSource,
  ListingState,
  ListingSubmissionResult,
} from '@rental/contracts';
import { opaqueId } from '../auth/hash.js';
import type { MediaRepository } from '../media/repository.js';
import { fingerprintForListing, type ListingFingerprintParts } from './fingerprints.js';
import type {
  ListingRepository,
  ListingReviewDecisionPersistResult,
  ListingReviewDecisionStoredResult,
  ListingReviewSnapshot,
  StoredAutomatedCheckRun,
  StoredListingAuditEvent,
  StoredPublisherDeclaration,
  StoredReviewDecision,
  ListingSubmissionStoredResult,
  StoredListing,
} from './repository.js';
import { InvalidReviewCursorError } from './repository.js';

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
  private readonly fingerprints: ListingFingerprintParts[] = [];
  private readonly attempts: { ownerId: string; createdAt: Date }[] = [];
  private readonly declarations = new Map<string, StoredPublisherDeclaration>();
  private readonly checks = new Map<string, StoredAutomatedCheckRun>();
  private readonly decisions: StoredReviewDecision[] = [];
  private readonly audits: StoredListingAuditEvent[] = [];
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
          listing.status === 'manual_review' &&
          (!input.category || listing.category === input.category) &&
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
    } else if (current.status !== 'manual_review') {
      stored = {
        ok: false,
        status: 409,
        code: 'STATE_CONFLICT',
        message: 'Only listings awaiting manual review can receive moderation decisions',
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
      const updated = {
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
        fromStatus: current.status,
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
        action: 'moderation_decision_applied',
        fromStatus: current.status,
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
}

const statusForDecision = (decision: AdminListingReviewDecision): ListingState => {
  if (decision === 'approve') return 'live';
  if (decision === 'request_changes') return 'changes_required';
  return 'rejected';
};

const compareForReviewQueue = (
  a: StoredListing,
  b: StoredListing,
  order: AdminListingReviewFilters['order'],
) => {
  const timeA = (a.submittedAt ?? a.updatedAt).getTime();
  const timeB = (b.submittedAt ?? b.updatedAt).getTime();
  const time = order === 'oldest' ? timeA - timeB : timeB - timeA;
  return time || a.id.localeCompare(b.id) * (order === 'oldest' ? 1 : -1);
};

const encodeReviewCursor = (listing: StoredListing) =>
  Buffer.from(
    JSON.stringify({ submittedAt: (listing.submittedAt ?? listing.updatedAt).toISOString(), id: listing.id }),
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
  const value = (listing.submittedAt ?? listing.updatedAt).toISOString();
  if (order === 'oldest') {
    return value > cursor.submittedAt || (value === cursor.submittedAt && listing.id > cursor.id);
  }
  return value < cursor.submittedAt || (value === cursor.submittedAt && listing.id < cursor.id);
};

const toRequiredFieldSource = (
  listing: StoredListing,
  overrides: Partial<ListingRequiredFieldSource> = {},
): ListingRequiredFieldSource => {
  const source: ListingRequiredFieldSource = {
    category: listing.category,
    publisherRole: listing.publisherRole,
    ...overrides,
  };
  if (listing.draft.title !== undefined) source.title = listing.draft.title;
  if (listing.draft.location !== undefined) source.location = listing.draft.location;
  if (listing.draft.cost !== undefined) source.cost = listing.draft.cost;
  if (listing.draft.details !== undefined) source.details = listing.draft.details;
  if (listing.draft.policies !== undefined) source.policies = listing.draft.policies;
  if (listing.draft.amenities !== undefined) source.amenities = listing.draft.amenities;
  if (listing.draft.zeroBrokerageClaimed !== undefined) {
    source.zeroBrokerageClaimed = listing.draft.zeroBrokerageClaimed;
  }
  return source;
};
