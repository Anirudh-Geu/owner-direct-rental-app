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

export interface ListingRepository {
  createListing(
    input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredListing>;
  findListingById(id: string): Promise<StoredListing | null>;
  findListingByCreateIdempotencyKey(ownerId: string, key: string): Promise<StoredListing | null>;
  listListingsForOwner(ownerId: string): Promise<StoredListing[]>;
  updateListingDraft(
    id: string,
    patch: { draft: ListingDraftData; category: ListingCategory; version: number },
  ): Promise<StoredListing>;
}
