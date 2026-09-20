import type {
  ListingRequiredFieldSource,
  ListingState,
  ListingSubmissionResult,
} from '@rental/contracts';
import { opaqueId } from '../auth/hash.js';
import type { MediaRepository } from '../media/repository.js';
import { fingerprintForListing, type ListingFingerprintParts } from './fingerprints.js';
import type {
  ListingRepository,
  ListingSubmissionStoredResult,
  StoredListing,
} from './repository.js';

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

  constructor(private readonly media?: MediaRepository) {}

  async createListing(input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    const listing = { ...input, id: opaqueId(), createdAt: now, updatedAt: now };
    this.listings.set(listing.id, listing);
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
      const result: ListingSubmissionResult = {
        listingId: current.id,
        status: finalStatus,
        version: finalStatus === 'draft' ? current.version : current.version + 1,
        manualReviewRequired: finalStatus === 'manual_review',
        reasonCodes: check.reasonCodes,
        messages: check.messages,
        checkRunId: opaqueId(),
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
        const updated = {
          ...current,
          status: finalStatus,
          version: current.version + 1,
          declarationId: opaqueId(),
          latestAutomatedCheckRunId: result.checkRunId,
          submittedAt: now,
          ...(finalStatus === 'live' ? { liveAt: now } : {}),
          updatedAt: now,
        };
        this.listings.set(input.listingId, updated);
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

  setListingStatusForTest(id: string, status: StoredListing['status']) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    this.listings.set(id, { ...current, status });
  }
}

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
