import { createHash } from 'node:crypto';
import type {
  AdminGuidedPhotoSummary,
  AdminReviewDecisionListingDto,
  AdminReviewListingDto,
  AdminListingReviewDecisionRequest,
  AdminListingReviewDecisionResponse,
  AdminListingReviewFilters,
  AdminListingReviewQueueItem,
  AdminListingReviewQueueResponse,
  AdminListingReviewDetail,
  AdminPublisherDeclarationSummary,
  AdminReviewDecisionRecord,
  MediaProvider,
} from '@rental/contracts';
import { getMissingListingRequiredFields } from '@rental/contracts';
import type { AuthRepository } from '../auth/repository.js';
import { AppError } from '../errors.js';
import type { AuthenticatedUser } from '../types.js';
import type { MediaRepository, StoredMediaAsset } from '../media/repository.js';
import type {
  ListingRepository,
  ListingReviewSnapshot,
  StoredListing,
  StoredReviewDecision,
} from './repository.js';
import { InvalidReviewCursorError } from './repository.js';

export class AdminListingReviewService {
  constructor(
    private readonly listings: ListingRepository,
    private readonly media: MediaRepository,
    private readonly mediaProvider: MediaProvider,
    private readonly authRepository: AuthRepository,
  ) {}

  async listQueue(input: AdminListingReviewFilters): Promise<AdminListingReviewQueueResponse> {
    let page: Awaited<ReturnType<ListingRepository['listReviewQueue']>>;
    try {
      page = await this.listings.listReviewQueue(input);
    } catch (error) {
      if (error instanceof InvalidReviewCursorError) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Review queue cursor is invalid');
      }
      throw error;
    }
    const results = await Promise.all(page.results.map((snapshot) => this.toQueueItem(snapshot)));
    return { results, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) };
  }

  async getDetail(listingId: string): Promise<AdminListingReviewDetail> {
    const snapshot = await this.requireReviewSnapshot(listingId);
    if (
      snapshot.listing.status !== 'manual_review' &&
      snapshot.listing.pendingRevision?.status !== 'manual_review'
    ) {
      throw new AppError(409, 'STATE_CONFLICT', 'Listing is not awaiting manual review', {
        currentStatus: snapshot.listing.status,
      });
    }
    return this.toDetail(snapshot);
  }

  async decide(
    actor: AuthenticatedUser,
    listingId: string,
    input: AdminListingReviewDecisionRequest,
    idempotencyKey: string,
    correlationId?: string,
  ): Promise<AdminListingReviewDecisionResponse> {
    const request = {
      actorId: actor.id,
      listingId,
      idempotencyKey,
      requestFingerprint: decisionRequestFingerprint({ actorId: actor.id, listingId, body: input }),
      decision: input.decision,
      reasonCode: input.reasonCode,
      ...(input.note ? { note: input.note } : {}),
      expectedVersion: input.expectedVersion,
      ...(correlationId ? { correlationId } : {}),
    };
    let result: Awaited<ReturnType<ListingRepository['decideListingReview']>> | undefined;
    for (let attempt = 0; attempt < decisionReplayAttempts; attempt += 1) {
      result = await this.listings.decideListingReview(request);
      if (result.ok || result.reason !== 'in_progress') break;
      await sleep(decisionReplayBackoffMs[attempt] ?? decisionReplayBackoffMs.at(-1)!);
    }
    if (!result || (!result.ok && result.reason === 'in_progress')) {
      throw new AppError(
        409,
        'REQUEST_IN_PROGRESS',
        'An identical moderation decision request is still in progress; retry with the same Idempotency-Key',
      );
    }
    if (!result.ok) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used for a different moderation decision request',
      );
    }
    if (!result.stored.ok) {
      throw new AppError(
        result.stored.status,
        result.stored.code,
        result.stored.message,
        result.stored.details,
      );
    }
    return {
      decision: toDecisionDto(result.stored.decision),
      listing: toDecisionListingDto(result.stored.listing),
    };
  }

  private async requireReviewSnapshot(listingId: string) {
    const snapshot = await this.listings.getReviewSnapshot(listingId);
    if (!snapshot) throw new AppError(404, 'NOT_FOUND', 'Listing was not found');
    return snapshot;
  }

  private async toQueueItem(snapshot: ListingReviewSnapshot): Promise<AdminListingReviewQueueItem> {
    const media = await this.listActiveMedia(snapshot.listing);
    const cover = media.find((asset) => asset.guidedLabel === 'cover') ?? media[0];
    const reviewListing = listingForReview(snapshot.listing);
    return {
      listingId: snapshot.listing.id,
      category: reviewListing.category,
      ...(reviewListing.draft.title ? { title: reviewListing.draft.title } : {}),
      status: 'manual_review',
      version: snapshot.listing.version,
      ...(reviewListing.submittedAt
        ? { submittedAt: reviewListing.submittedAt.toISOString() }
        : {}),
      updatedAt: snapshot.listing.updatedAt.toISOString(),
      location: {
        ...(reviewListing.draft.location?.address?.city
          ? { city: reviewListing.draft.location.address.city }
          : {}),
        ...(reviewListing.draft.location?.address?.locality
          ? { locality: reviewListing.draft.location.address.locality }
          : {}),
        ...(reviewListing.draft.location?.publicLocationLabel
          ? { publicLocationLabel: reviewListing.draft.location.publicLocationLabel }
          : {}),
      },
      publisher: await this.publisherSummary(snapshot),
      ...(snapshot.latestCheck ? { risk: toRiskDto(snapshot.latestCheck) } : {}),
      media: {
        totalReady: media.filter((asset) => asset.status === 'ready').length,
        guidedLabels: media
          .map((asset) => asset.guidedLabel)
          .filter((label): label is NonNullable<typeof label> => Boolean(label)),
        ...(cover ? { coverUrl: this.mediaProvider.buildDeliveryUrls(cover.publicId).thumbnail } : {}),
      },
    };
  }

  private async toDetail(snapshot: ListingReviewSnapshot): Promise<AdminListingReviewDetail> {
    const media = await this.listActiveMedia(snapshot.listing);
    const materialRevision = snapshot.listing.pendingRevision?.status === 'manual_review'
      ? snapshot.listing.pendingRevision
      : undefined;
    const reviewListing = listingForReview(snapshot.listing);
    return {
      reviewKind: materialRevision ? 'material_edit' : 'initial_submission',
      listing: {
        ...toAdminReviewListingDto(reviewListing),
        status: 'manual_review',
        ...(reviewListing.submittedAt
          ? { submittedAt: reviewListing.submittedAt.toISOString() }
          : {}),
      },
      ...(materialRevision ? { changedFields: materialRevision.changedFields } : {}),
      ...(materialRevision ? { baseVersion: materialRevision.baseVersion } : {}),
      ...(materialRevision ? { revisionId: materialRevision.id } : {}),
      publisher: await this.publisherSummary(snapshot),
      ...(snapshot.latestCheck ? { risk: toRiskDto(snapshot.latestCheck) } : {}),
      media: media.map((asset) => this.toMediaDto(asset)),
      decisions: snapshot.decisions.map(toDecisionDto),
    };
  }

  private async publisherSummary(
    snapshot: ListingReviewSnapshot,
  ): Promise<AdminPublisherDeclarationSummary> {
    const user = await this.authRepository.findUserById(snapshot.listing.ownerId);
    return {
      publisherRole: snapshot.declaration?.publisherRole ?? snapshot.listing.publisherRole,
      phoneVerified: Boolean(user?.phoneVerifiedAt) || Boolean(snapshot.declaration),
      declarationTextVersion: snapshot.declaration?.declarationTextVersion ?? 'unknown',
      termsVersion: snapshot.declaration?.termsVersion ?? 'unknown',
      declaredAge18: snapshot.declaration?.declaredAge18 ?? false,
      declaredNoBrokerage:
        snapshot.declaration?.declaredNoBrokerage ??
        snapshot.listing.draft.zeroBrokerageClaimed === true,
      acceptedAt: (snapshot.declaration?.acceptedAt ?? snapshot.listing.submittedAt ?? snapshot.listing.updatedAt).toISOString(),
    };
  }

  private async listActiveMedia(listing: StoredListing) {
    return this.media.listActiveForListing(listing.id, listing.ownerId);
  }

  private toMediaDto(asset: StoredMediaAsset): AdminGuidedPhotoSummary {
    return {
      id: asset.id,
      ...(asset.guidedLabel ? { guidedLabel: asset.guidedLabel } : {}),
      sortOrder: asset.sortOrder,
      status: asset.status,
      mimeType: asset.mimeType,
      bytes: asset.bytes,
      width: asset.width,
      height: asset.height,
      urls: this.mediaProvider.buildDeliveryUrls(asset.publicId),
      createdAt: asset.createdAt.toISOString(),
    };
  }
}

const toAdminReviewListingDto = (listing: StoredListing): AdminReviewListingDto => ({
  id: listing.id,
  category: listing.category,
  publisherRole: listing.publisherRole,
  status: listing.status,
  draft: listing.draft,
  missingRequiredFields: getMissingListingRequiredFields({
    category: listing.category,
    publisherRole: listing.publisherRole,
    ...(listing.draft.title !== undefined ? { title: listing.draft.title } : {}),
    ...(listing.draft.location !== undefined ? { location: listing.draft.location } : {}),
    ...(listing.draft.cost !== undefined ? { cost: listing.draft.cost } : {}),
    ...(listing.draft.details !== undefined ? { details: listing.draft.details } : {}),
    ...(listing.draft.policies !== undefined ? { policies: listing.draft.policies } : {}),
    ...(listing.draft.amenities !== undefined ? { amenities: listing.draft.amenities } : {}),
    ...(listing.draft.zeroBrokerageClaimed !== undefined
      ? { zeroBrokerageClaimed: listing.draft.zeroBrokerageClaimed }
      : {}),
  }),
  version: listing.version,
  ...(listing.submittedAt ? { submittedAt: listing.submittedAt.toISOString() } : {}),
  createdAt: listing.createdAt.toISOString(),
  updatedAt: listing.updatedAt.toISOString(),
});

const toDecisionListingDto = (listing: StoredListing): AdminReviewDecisionListingDto => ({
  id: listing.id,
  category: listing.category,
  publisherRole: listing.publisherRole,
  status: listing.status,
  version: listing.version,
  ...(listing.submittedAt ? { submittedAt: listing.submittedAt.toISOString() } : {}),
  updatedAt: listing.updatedAt.toISOString(),
});

const toRiskDto = (check: NonNullable<ListingReviewSnapshot['latestCheck']>) => ({
  checkRunId: check.runId,
  result: check.result,
  reasonCodes: check.reasonCodes,
  messages: check.messages,
  createdAt: check.createdAt.toISOString(),
});

const toDecisionDto = (decision: StoredReviewDecision): AdminReviewDecisionRecord => ({
  id: decision.id,
  decision: decision.decision,
  fromStatus: decision.fromStatus,
  toStatus: decision.toStatus,
  reasonCode: decision.reasonCode,
  ...(decision.note ? { note: decision.note } : {}),
  createdAt: decision.createdAt.toISOString(),
  ...(decision.correlationId ? { correlationId: decision.correlationId } : {}),
});

const decisionReplayAttempts = 6;
const decisionReplayBackoffMs = [10, 25, 50, 100, 200, 300] as const;

const sleep = (milliseconds: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const decisionRequestFingerprint = (input: {
  actorId: string;
  listingId: string;
  body: AdminListingReviewDecisionRequest;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'POST',
        path: `/admin/listing-reviews/${input.listingId}/decisions`,
        actorId: input.actorId,
        body: input.body,
      }),
    )
    .digest('hex');

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

const listingForReview = (listing: StoredListing): StoredListing => {
  if (listing.pendingRevision?.status !== 'manual_review') return listing;
  return {
    ...listing,
    category: listing.pendingRevision.category,
    draft: listing.pendingRevision.draft,
    status: 'manual_review',
    submittedAt: listing.pendingRevision.submittedAt,
    updatedAt: listing.pendingRevision.updatedAt,
  };
};
