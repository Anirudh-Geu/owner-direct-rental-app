import { opaqueId } from '../auth/hash.js';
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
  private readonly fingerprints: Parameters<ListingRepository['submitListing']>[0]['fingerprint'][] =
    [];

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

  async getDuplicateSignals(input: Parameters<ListingRepository['getDuplicateSignals']>[0]) {
    const hourStart = input.now.getTime() - 60 * 60 * 1000;
    const exactFingerprintMatches = this.fingerprints.filter(
      (fingerprint) =>
        fingerprint.listingId !== input.listingId &&
        fingerprint.normalizedAddressHash === input.fingerprint.normalizedAddressHash &&
        fingerprint.contentFingerprintHash === input.fingerprint.contentFingerprintHash &&
        fingerprint.unitFingerprintHash === input.fingerprint.unitFingerprintHash,
    ).length;
    const ownerDraftSubmissionsLastHour = [...this.submissions.values()].filter(
      (submission) => {
        const listing = this.listings.get(submission.listingId);
        return (
          submission.ownerId === input.ownerId &&
          submission.status === 'stored' &&
          listing?.submittedAt &&
          listing.submittedAt.getTime() >= hourStart
        );
      },
    ).length;
    return { exactFingerprintMatches, ownerDraftSubmissionsLastHour };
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
    this.submissions.set(input.idempotencyKey, {
      ownerId: input.ownerId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'in_progress',
    });

    const current = this.listings.get(input.listingId);
    let stored = input.storedResult;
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
    } else if (input.finalStatus !== 'draft' && input.storedResult.ok) {
      const now = input.declaration.acceptedAt;
      const updated = {
        ...current,
        status: input.finalStatus,
        version: current.version + 1,
        declarationId: opaqueId(),
        latestAutomatedCheckRunId: input.storedResult.data.checkRunId,
        submittedAt: now,
        ...(input.finalStatus === 'live' ? { liveAt: now } : {}),
        updatedAt: now,
      };
      this.listings.set(input.listingId, updated);
      stored = {
        ...input.storedResult,
        data: {
          ...input.storedResult.data,
          status: updated.status,
          version: updated.version,
          updatedAt: updated.updatedAt.toISOString(),
        },
      };
    }

    this.fingerprints.push(input.fingerprint);
    this.submissions.set(input.idempotencyKey, {
      ownerId: input.ownerId,
      listingId: input.listingId,
      requestFingerprint: input.requestFingerprint,
      status: 'stored',
      result: stored,
    });
    return { ok: true as const, stored };
  }

  setListingStatusForTest(id: string, status: StoredListing['status']) {
    const current = this.listings.get(id);
    if (!current) throw new Error('Listing not found');
    this.listings.set(id, { ...current, status });
  }
}
