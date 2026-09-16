import type {
  ListingCategory,
  ListingDraftCreateRequest,
  ListingDraftUpdateRequest,
  ListingState,
  PublisherRole,
} from '@rental/contracts';

export type ListingDraftData = Omit<ListingDraftCreateRequest, 'category'>;

export interface StoredListing {
  id: string;
  ownerId: string;
  category: ListingCategory;
  publisherRole: PublisherRole;
  status: ListingState;
  draft: ListingDraftData;
  version: number;
  createIdempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ListingPatchData = Omit<ListingDraftUpdateRequest, 'version' | 'targetStatus'>;

export type ListingDraftUpdateFailureReason =
  | 'not_found_or_forbidden'
  | 'invalid_state'
  | 'version_conflict';

export type ListingDraftUpdateResult =
  | { ok: true; listing: StoredListing }
  | {
      ok: false;
      reason: ListingDraftUpdateFailureReason;
      currentVersion?: number;
      currentStatus?: ListingState;
    };

export interface ListingRepository {
  createListing(
    input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredListing>;
  findListingById(id: string): Promise<StoredListing | null>;
  findListingByCreateIdempotencyKey(ownerId: string, key: string): Promise<StoredListing | null>;
  listListingsForOwner(ownerId: string): Promise<StoredListing[]>;
  updateListingDraft(input: {
    id: string;
    ownerId: string;
    expectedVersion: number;
    draft: ListingDraftData;
    category: ListingCategory;
  }): Promise<ListingDraftUpdateResult>;
}
