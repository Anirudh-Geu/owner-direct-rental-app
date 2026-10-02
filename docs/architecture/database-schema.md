# Database Schema and Indexes

Owner-Direct Rental Marketplace

## 1. Conventions

- Database: MongoDB Atlas.
- ODM: Mongoose with TypeScript types and Zod DTO validation at API boundaries.
- Primary key: MongoDB `_id` ObjectId unless noted.
- Common fields: `createdAt`, `updatedAt`, `deletedAt`, `schemaVersion`.
- Soft deletion is required for user-visible business records unless privacy deletion requires hard deletion or anonymization.
- Exact addresses, phone hashes, support-private content, and sensitive operational records shall be encrypted or hashed according to sensitivity.
- Public search DTOs must be projected from approved public fields only.
- First-release property posting uses phone-verified self-declaration. There is no mandatory or hidden ownership, identity, property-control, Aadhaar, registry, electricity bill, tax receipt, lease, management, or authorization document upload collection.
- "OwnerDirect" is only a temporary internal codename. Brand names, package identifiers, domains, emails, support contacts, emergency contacts, moderator identities, and budget thresholds belong in configuration, not hardcoded application constants.
- Phase 3A implements private listing draft persistence only. It does not implement media upload, automated checks, moderation decisions, publication, public search, map search, contact, visits, or public listing detail.
- Phase 3A draft autosave must be persisted with one atomic conditional update on listing ID, owner ID, `draft` status, and expected `version`; the version increments only when that conditional update succeeds.
- Phase 3C implements private listing submission from `draft` through deterministic automated checks to `live` or `manual_review`. It stores no fabricated risk scores and performs no AI, OCR, computer-vision, or external moderation checks.
- Phase 3E implements admin review decisions for initial submissions in `manual_review`. Decisions are idempotent, optimistic-version checked, audited, and transactionally persisted with the listing state change.
- Phase 3F implements live listing edits by preserving the approved live representation in `properties.draft` and storing at most one active embedded `pendingRevision` for material edits awaiting checks or review.
- Phase 4 public discovery projects only approved `live` `properties.draft` data. Pending revisions remain private until approved and are never used for public search/detail/map results.
- Phase 5 owner operations store freshness confirmation metadata on `properties.freshness`, operational listing statuses on `properties.status`, and PG/shared availability units in `units`.

## 2. Retention Policy Requiring Legal Review

| Data category                       | Retention                                             |
| ----------------------------------- | ----------------------------------------------------- |
| Normal chat messages                | Retain for 2 years or until justified deletion        |
| Reports and appeal records          | Retain for 3 years                                    |
| Security and admin audit logs       | Retain for 3 years                                    |
| Deleted-account operational records | Delete or anonymize within 30 days                    |
| Backups                             | Maximum rolling retention of 30 days                  |
| Legal disputes or lawful requests   | Documented legal hold may override ordinary retention |

## 3. Collections

### 3.1 `users`

```ts
{
  _id: ObjectId,
  providerUid: string,
  phoneHash: string,
  phoneCountryCode: "IN",
  phoneVerifiedAt?: Date,
  roles: ("seeker" | "owner" | "pg_manager" | "moderator" | "support" | "privacy_admin" | "admin")[],
  activeRole: "seeker" | "owner" | "pg_manager",
  displayName?: string,
  avatarMediaId?: ObjectId,
  language: "en" | "hi",
  age18DeclaredAt?: Date,
  status: "active" | "warned" | "suspended" | "banned" | "deletion_pending" | "deleted",
  statusReason?: string,
  memberSince: Date,
  ownerProfile?: {
    businessName?: string,
    managerName?: string,
    displayedStaffContact?: { name: string, role?: string, phoneMasked?: string },
    responseRatePct?: number,
    typicalResponseMinutes?: number,
    activeListingCount?: number
  },
  seekerProfile?: {
    preferredCities?: string[],
    preferredCategories?: string[]
  },
  consentVersions: {
    terms?: string,
    privacy?: string,
    marketing?: string,
    age?: string,
    listingDeclaration?: string
  },
  lastSeenAt?: Date,
  deletedAt?: Date
}
```

Indexes:

- Unique `{ providerUid: 1 }`
- Unique `{ phoneHash: 1 }`
- `{ roles: 1, status: 1 }`
- `{ status: 1, createdAt: -1 }`
- `{ deletedAt: 1 }` sparse

### 3.2 `userDevices`

Indexes: `{ userId: 1, lastSeenAt: -1 }`, `{ deviceHash: 1 }`, `{ "pushTokens.tokenHash": 1 }`

### 3.3 `consentRecords`

Append-only record of terms, privacy, marketing, age, and listing declaration consent.

Indexes: `{ userId: 1, consentType: 1, grantedAt: -1 }`, `{ consentType: 1, version: 1 }`

### 3.4 `locations`

Stores states, cities, localities, aliases, landmarks, colleges, office hubs, transit points, and service areas.

Indexes:

- Unique `{ type: 1, slug: 1, parentId: 1 }`
- Text `{ name: "text", aliases: "text" }`
- `{ citySlug: 1, type: 1, active: 1 }`
- `{ geo: "2dsphere" }`
- `{ polygon: "2dsphere" }`

### 3.5 `properties`

```ts
{
  _id: ObjectId,
  ownerId: ObjectId,
  managerIds: ObjectId[],
  category: "pg_hostel_bed" | "shared_room" | "independent_room" | "studio_1rk" | "flat" | "independent_house",
  publisherRole: "property_owner" | "pg_manager",
  title: string,
  description: string,
  status: "draft" | "automated_check" | "manual_review" | "changes_required" | "live" | "paused" | "occupied" | "expired" | "hidden" | "suspended" | "rejected" | "deleted",
  visibility: "private" | "public_approx_area",
  draft?: {
    title?: string,
    description?: string,
    location?: object,
    cost?: object,
    details?: object,
    policies?: object,
    amenities?: string[],
    units?: object[],
    zeroBrokerageClaimed?: boolean
  },
  pendingRevision?: {
    id: string,
    status: "automated_check" | "manual_review" | "changes_required" | "rejected",
    category: "pg_hostel_bed" | "shared_room" | "independent_room" | "studio_1rk" | "flat" | "independent_house",
    draft: object,
    baseVersion: number,
    revisionVersion: number,
    changedFields: {
      path: string,
      classification: "harmless" | "material" | "prohibited",
      beforeSummary?: string,
      afterSummary?: string
    }[],
    automatedCheckRunId?: ObjectId,
    checkResult?: "passed_publish" | "manual_review" | "changes_required",
    reasonCodes: string[],
    messages: string[],
    proposedFingerprint?: {
      listingId: ObjectId | string,
      ownerId: ObjectId | string,
      category: string,
      normalizedAddressHash: string,
      contentFingerprintHash: string,
      unitFingerprintHash: string,
      createdAt: Date
    },
    previousFingerprint?: {
      listingId: ObjectId | string,
      ownerId: ObjectId | string,
      category: string,
      normalizedAddressHash: string,
      contentFingerprintHash: string,
      unitFingerprintHash: string,
      createdAt: Date
    },
    submittedAt: Date,
    updatedAt: Date,
    supersededAt?: Date
  },
  zeroBrokerageClaimed: boolean,
  declarationId?: ObjectId,
  mediaMutationVersion?: number,
  location: {
    point: { type: "Point", coordinates: [number, number] },
    approximatePoint: { type: "Point", coordinates: [number, number] },
    state: string,
    city: string,
    citySlug: string,
    locality: string,
    postalCode?: string,
    addressEncrypted: string,
    addressNormalizedHash: string,
    landmarkRefs: ObjectId[],
    neighborhoodNotes?: string
  },
  cost: {
    baseRent: number,
    maintenance?: number,
    mealCharge?: number,
    electricityMethod: "included" | "metered" | "fixed" | "actuals" | "not_included",
    electricityFixed?: number,
    water?: number,
    wifi?: number,
    otherRecurring: { label: string, amount: number }[],
    deposit: number,
    estimatedMonthlyTotal: number,
    estimatedBeforeMoveIn: number,
    currency: "INR"
  },
  details: {
    furnishing?: "unfurnished" | "semi_furnished" | "furnished",
    floor?: number,
    totalFloors?: number,
    sizeSqFt?: number,
    sharingCount?: number,
    availabilityDate: Date,
    minimumStayMonths?: number,
    noticePeriodDays?: number,
    lockInMonths?: number
  },
  policies: {
    genderPolicy?: "male" | "female" | "any" | "family" | "other",
    tenantPreference?: string[],
    meals?: "included" | "available_paid" | "not_available",
    cooking?: "allowed" | "not_allowed" | "limited",
    smoking?: "allowed" | "not_allowed",
    pets?: "allowed" | "not_allowed" | "case_by_case",
    curfew?: string,
    visitorPolicy?: string,
    houseRules: string[]
  },
  amenities: string[],
  mediaIds: ObjectId[],
  coverMediaId?: ObjectId,
  trustSignals: {
    phoneVerifiedAt?: Date,
    selfDeclaredPublisherRole: "property_owner" | "pg_manager",
    zeroBrokerageClaimed: boolean,
    availabilityLastConfirmedAt?: Date
  },
  freshness: {
    lastConfirmedAt?: Date,
    nextConfirmationDueAt?: Date,
    missedReminderCount: number,
    staleSuppressedAt?: Date
  },
  automatedChecks: {
    latestRunId?: ObjectId,
    passedRequiredFields: boolean,
    passedPhotoValidation: boolean,
    passedDuplicateSpamChecks: boolean,
    passedProhibitedContentChecks: boolean
  },
  metrics: {
    viewCount: number,
    favoriteCount: number,
    contactRequestCount: number,
    visitRequestCount: number,
    ownerResponseRatePct?: number
  },
  searchCard: {
    rent: number,
    estimatedMonthlyTotal: number,
    locality: string,
    primaryPhotoUrl?: string,
    availabilityDate: Date,
    trustSummary: string[]
  },
  version: number,
  createIdempotencyKey?: string,
  declarationId?: ObjectId,
  latestAutomatedCheckRunId?: ObjectId | string,
  submittedAt?: Date,
  liveAt?: Date,
  expiresAt?: Date,
  deletedAt?: Date
}
```

Indexes:

- `{ "location.point": "2dsphere" }`
- `{ "location.approximatePoint": "2dsphere" }`
- `{ status: 1, category: 1, "location.citySlug": 1, "details.availabilityDate": 1 }`
- `{ status: 1, "location.citySlug": 1, "cost.baseRent": 1 }`
- `{ status: 1, "location.citySlug": 1, "cost.estimatedBeforeMoveIn": 1 }`
- `{ status: 1, updatedAt: -1, _id: -1 }`
- `{ status: 1, updatedAt: 1, _id: 1 }`
- `{ status: 1, "draft.cost.baseRentRupees": 1, updatedAt: -1, _id: -1 }`
- `{ status: 1, "draft.details.availabilityDate": 1, updatedAt: -1, _id: -1 }`
- `{ status: 1, "draft.amenities": 1, updatedAt: -1, _id: -1 }`
- `{ status: 1, "freshness.lastConfirmedAt": -1 }`
- `{ ownerId: 1, status: 1, updatedAt: -1 }`
- `{ status: 1, category: 1, submittedAt: 1, _id: 1 }`
- `{ status: 1, category: 1, submittedAt: -1, _id: -1 }`
- Unique sparse `{ ownerId: 1, createIdempotencyKey: 1 }`
- `{ _id: 1, ownerId: 1, version: 1 }`
- `{ latestAutomatedCheckRunId: 1 }` sparse
- `{ "pendingRevision.status": 1, category: 1, submittedAt: 1, _id: 1 }`
- `{ "pendingRevision.status": 1, "pendingRevision.category": 1, "pendingRevision.submittedAt": 1, _id: 1 }`
- `{ "pendingRevision.status": 1, "pendingRevision.category": 1, "pendingRevision.submittedAt": -1, _id: -1 }`
- `{ _id: 1, ownerId: 1, "pendingRevision.id": 1 }`
- `{ "location.addressNormalizedHash": 1 }`
- Text `public_listing_text` over `draft.title`, `draft.description`, `draft.amenities`, `location.city`, `location.locality`, `location.state`, and `draft.location.publicLocationLabel`

Phase 3A note: runtime stores owner draft input in `draft` and projects city/locality/state/approximate point to indexable fields. Exact/private address remains inside private owner/internal draft data and is not projected into public DTOs. Approximate geospatial support is present through `location.approximatePoint`; precise coordinates are not required for draft creation. Runtime schemas validate enums for category, publisher role, listing status, visibility, unit status, automated-check trigger/result, review target/decision, pending revision status, and listing audit action/status fields. Phase 3C media mutations use the internal `mediaMutationVersion` guard to create a transactional write conflict with publication; it is not exposed in owner/public DTOs. Phase 3E/3F queue indexes support active `manual_review` lookup, latest-check reason filtering through `latestAutomatedCheckRunId`, effective review-time cursor pagination, and pending revision category/time lookup. The effective review timestamp is `pendingRevision.submittedAt` for material-review revisions and listing `submittedAt` with fallback for initial submissions. Phase 3F stores only one authoritative embedded `pendingRevision` per property, uses the pending-revision indexes for material-edit review lookup and stale-decision protection, and keeps the previously approved live representation in `draft` until approval. Phase 4 public search/map/detail queries read only `status=live` records and the current approved `draft`; pending revisions, exact/private address fields, owner IDs, fingerprints, moderation notes, and internal evidence are not returned. Phase 5 owner operations update `status` and `freshness` with optimistic listing versions; stale suppression moves overdue live listings to `expired`, which removes them from public discovery without deleting owner data. Public DTOs may expose only bounded availability freshness fields. `proposedFingerprint` and `previousFingerprint` are internal HMAC guard material: approval applies the proposed guard or removes the listing's stale old guard when another listing already owns the approved duplicate fingerprint, while cancellation/rejection/request-changes restore or retain the approved live guard. These fields are not returned in owner/admin/public DTOs or audit metadata.

### 3.6 `publisherDeclarations`

Records the self-declaration required before posting.

```ts
{
  _id: ObjectId,
  userId: ObjectId,
  propertyId: ObjectId,
  publisherRole: "property_owner" | "pg_manager",
  declarationTextVersion: string,
  declarationTextHash: string,
  declaredAge18: boolean,
  declaredNoBrokerage: boolean,
  termsVersion: string,
  acceptedAt: Date,
  ipHash?: string,
  deviceHash?: string
}
```

Indexes: `{ userId: 1, acceptedAt: -1 }`, `{ propertyId: 1 }`, `{ declarationTextVersion: 1 }`

### 3.7 `automatedCheckRuns`

```ts
{
  _id: ObjectId,
  runId: string,
  propertyId: ObjectId,
  triggeredBy: ObjectId | "system",
  trigger: "submit" | "edit" | "renew" | "report" | "scheduled",
  revisionId?: string,
  result: "passed_publish" | "manual_review" | "changes_required",
  reasonCodes: string[],
  evidence: object,
  messages: string[],
  createdAt: Date
}
```

Indexes: unique `{ runId: 1 }`, `{ propertyId: 1, createdAt: -1 }`, sparse `{ propertyId: 1, revisionId: 1 }`, `{ result: 1, createdAt: -1 }`, `{ reasonCodes: 1, _id: 1 }`

Phase 3C check runs persist deterministic reason codes and bounded evidence only. Current checks cover required fields/photos, exact normalized duplicate signals, repeated submission/edit signals, brokerage/prohibited/document-evidence/contact text, implausible numeric values, inconsistent category details, and basic ready-photo metadata. There is no stored risk score unless a future real scoring system is approved and documented. Phase 3E/3F review queue reason filtering is applied inside MongoDB: it scans the indexed active review queue, derives the effective review timestamp, converts each candidate listing's `latestAutomatedCheckRunId` to an ObjectId, and performs a bounded `$lookup` to that single latest check with the requested `reasonCodes` value before effective-time sorting/pagination. Historical runs do not qualify a listing for a current reason filter, and the API does not load a global automated-check ID set into Node memory.

Phase 3F edit check runs use `trigger=edit` and may include a `revisionId`. Stored evidence remains bounded to safe deterministic evidence such as missing field keys, guided-photo labels, exact duplicate counts, and recent rolling-attempt counts; raw fingerprints, provider IDs, tokens, IP/device hashes, and unrestricted private data are not stored in audit metadata or DTOs.

### 3.7.1 `listingSubmissionIdempotencyKeys`

Durable idempotency records for `POST /api/v1/listings/:id/submit`.

```ts
{
  _id: ObjectId,
  key: string,
  ownerId: ObjectId | string,
  listingId: ObjectId | string,
  requestFingerprint: string,
  status: "in_progress" | "stored",
  result?: object,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ key: 1 }`, `{ ownerId: 1, listingId: 1, updatedAt: -1 }`

The request fingerprint covers owner, listing, endpoint, method, and the accepted declaration request. Same-key replays with the same fingerprint return stored success and stored non-retryable errors. Retryable validation failures such as missing required ready photos persist automated-check and audit attempt records but do not leave a permanent submission idempotency result, so the same key/request can be retried after the authoritative media/listing snapshot is corrected. Same-key reuse with a different stored fingerprint returns `IDEMPOTENCY_CONFLICT`.

### 3.7.1a `listingEditIdempotencyKeys`

Durable idempotency records for `POST /api/v1/listings/:id/edit`.

```ts
{
  _id: ObjectId,
  key: string,
  ownerId: ObjectId | string,
  listingId: ObjectId | string,
  requestFingerprint: string,
  status: "in_progress" | "stored",
  result?: object,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ key: 1 }`, `{ ownerId: 1, listingId: 1, updatedAt: -1 }`

The request fingerprint covers owner, listing, endpoint, method, expected versions, category, and patch body. Same-key identical retries replay the stored edit result before reclassifying the current live listing. Same-key reuse for a different edit returns `IDEMPOTENCY_CONFLICT`.

### 3.7.2 `listingFingerprintGuards`

Normalized duplicate-signal guard records. Sensitive address comparison material is HMAC-SHA-256 hashed with `LISTING_FINGERPRINT_PEPPER` and explicit `address`, `content`, and `unit` domain separation; raw exact address values and plain low-entropy SHA-256 address hashes are not stored here.

```ts
{
  _id: ObjectId,
  listingId: ObjectId | string,
  ownerId: ObjectId | string,
  category: ListingCategory,
  normalizedAddressHash: string,
  contentFingerprintHash: string,
  unitFingerprintHash: string,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ listingId: 1 }`, `{ ownerId: 1, category: 1 }`, unique `{ normalizedAddressHash: 1, contentFingerprintHash: 1, unitFingerprintHash: 1 }`

The unit fingerprint includes category/detail dimensions so legitimate separate units at the same property are not automatically merged. Duplicate signals route suspicious submissions and material edits to manual review rather than exposing exact address data or permanently blocking legitimate units. Material edit duplicate checks build the proposed revision fingerprint in the same Mongo transaction, exclude the current listing's guard, and restore the previous guard if the pending revision is not approved.

### 3.7.3 `listingSubmissionAttemptLedgers`

Deterministic owner attempt ledgers for repeated submission/material-edit signals, including failed validation attempts. The Mongo transaction appends each submission or material-edit attempt and prunes attempts older than the rolling preceding 60 minutes (`createdAt >= now - 60 minutes` remains counted), so the signal is not tied to wall-clock hour buckets.

```ts
{
  _id: ObjectId,
  ownerId: ObjectId | string,
  attempts: Date[],
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ ownerId: 1 }`, `{ attempts: 1 }`

### 3.7.4 `listingAuditEvents`

Submission and listing-state audit history.

```ts
{
  _id: ObjectId,
  propertyId: ObjectId | string,
  actorId: ObjectId | string,
  action: "draft_created" | "draft_autosaved" | "state_transition_requested" | "state_transition_rejected" | "state_transitioned" | "publisher_declaration_recorded" | "automated_check_completed" | "moderation_decision_applied" | "edit_revision_created" | "edit_revision_rejected" | "edit_revision_applied" | "edit_revision_cancelled" | "owner_operation_applied" | "inventory_unit_created" | "inventory_unit_updated" | "inventory_unit_deleted" | "stale_suppressed",
  fromStatus?: ListingState,
  toStatus?: ListingState,
  version: number,
  reasonCodes: string[],
  correlationId?: string,
  safeMetadata?: Record<string, unknown>,
  createdAt: Date
}
```

Indexes: `{ propertyId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`, `{ action: 1 }`

`automated_check_completed`, `state_transition_rejected`, submission `state_transitioned`, Phase 3E `moderation_decision_applied`, Phase 3F edit-revision audit records, and Phase 5 owner-operation/inventory/freshness records store applicable safe reason codes. Edit audit metadata stores only field paths/classifications plus bounded revision/check identifiers. Owner-operation audit metadata is bounded to operation names and whether a reason was provided, not unrestricted owner notes. Moderation audit metadata is bounded to safe fields such as decision ID, decision type, revision ID, and whether a note exists; unrestricted note text remains on the review decision record. Audit entries do not store raw phone numbers, email addresses, exact/private addresses, precise coordinates, fingerprint material, IP/device hashes, provider secrets, raw auth tokens, internal evidence blobs, or unrestricted user-entered text.

### 3.8 `propertyVersions`

Immutable review/change snapshots.

Indexes: `{ propertyId: 1, version: -1 }`, `{ createdAt: -1 }`

### 3.9 `units`

Room/bed inventory for PG and shared listings. Units are owned by the listing publisher and are not public address or document records.

```ts
{
  _id: ObjectId,
  propertyId: ObjectId | string,
  ownerId: ObjectId | string,
  status: "draft" | "available" | "occupied" | "paused",
  roomType?: string,
  occupancy?: number,
  totalBeds?: number,
  availableBeds?: number,
  rentOverrideRupees?: number,
  genderPolicy?: "male" | "female" | "any" | "family" | "other",
  availabilityDate?: string,
  version: number,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: `{ propertyId: 1, status: 1 }`, `{ propertyId: 1, roomType: 1 }`, `{ status: 1, availabilityDate: 1, availableBeds: -1 }`

Phase 5 unit create/update/delete operations are owner-scoped, listing-scoped, and version checked. Units do not store ownership, identity, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document data.

### 3.10 `mediaAssets`

Private draft listing photos for the Phase 3B media pipeline. The implemented routes are photo-only and do not store avatars, report/support attachments, videos, public listing media, or ownership/identity/property-control/Aadhaar/registry/bill/tax/lease/authorization documents.

```ts
{
  _id: ObjectId,
  listingId: ObjectId | string,
  ownerId: ObjectId | string,
  provider: "cloudinary",
  providerAssetId: string,
  publicId: string,
  resourceType: "image",
  format: "jpg" | "jpeg" | "png" | "webp" | "avif",
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/avif",
  bytes: number,
  width: number,
  height: number,
  guidedLabel?: "exterior" | "room" | "bathroom" | "kitchen" | "common_area" | "cover" | "other",
  slot: number, // internal quota slot, never exposed in media DTOs
  sortOrder: number,
  status: "ready" | "delete_pending" | "deleted" | "rejected",
  version: number,
  orderVersion: number,
  deleteFailureReason?: string,
  createdAt: Date,
  updatedAt: Date,
  deletedAt?: Date
}
```

Indexes: `{ listingId: 1, sortOrder: 1, status: 1 }`, `{ ownerId: 1, createdAt: -1 }`, unique `{ provider: 1, providerAssetId: 1 }`, unique `{ provider: 1, publicId: 1 }`, unique active partial `{ listingId: 1, ownerId: 1, slot: 1 }`, unique active partial `{ listingId: 1, ownerId: 1, sortOrder: 1 }`, `{ status: 1, updatedAt: -1 }`, `{ listingId: 1, ownerId: 1, orderVersion: 1 }`

Phase 3B uses optimistic order concurrency through `orderVersion`. Provider asset/public ID uniqueness prevents attaching the same Cloudinary asset twice, including across idempotent completion retries.

### 3.10.1 `mediaListingStates`

Per-listing private media guard state. This collection is used by the MongoDB repository to enforce the configured maximum active photo count atomically and to keep media order versions durable even when a listing has no active media.

```ts
{
  _id: ObjectId,
  listingId: ObjectId | string,
  ownerId: ObjectId | string,
  activeCount: number,
  orderVersion: number,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ listingId: 1, ownerId: 1 }`

### 3.10.2 `mediaDeleteIdempotencyKeys`

Durable idempotency records for private draft media deletion requests.

```ts
{
  _id: ObjectId,
  key: string,
  ownerId: ObjectId | string,
  listingId: ObjectId | string,
  mediaId: ObjectId | string,
  requestFingerprint: string,
  status: "in_progress" | "retryable" | "stored",
  leaseExpiresAt?: Date,
  lastFailureReason?: string,
  result?: {
    status: number,
    ok: boolean,
    data?: { removed: true },
    error?: { code: string, message: string, details?: unknown }
  },
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ key: 1 }`, `{ ownerId: 1, listingId: 1, mediaId: 1, updatedAt: -1 }`, `{ status: 1, leaseExpiresAt: 1 }`

Successful provider deletion is finalized in one MongoDB transaction with the media asset status, per-listing `activeCount`, `orderVersion`, active order compaction, and stored successful idempotency result. Provider failures and finalization failures leave the idempotency record retryable; expired `in_progress` leases can be safely reclaimed by the same request fingerprint.

### 3.11 `favorites`

Phase 4 seeker saved-listing records.

```ts
{
  _id: ObjectId,
  userId: ObjectId | string,
  listingId: ObjectId | string,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ userId: 1, listingId: 1 }`, `{ userId: 1, createdAt: -1, _id: -1 }`, `{ listingId: 1, createdAt: -1 }`

Favorites are not a public-access bypass. Listing joins always re-check `properties.status=live`; hidden/non-live favorites are returned to the owner seeker as hidden rows without public listing data.

### 3.12 `savedSearches`

Phase 4 seeker saved search records. Alert delivery is deferred.

```ts
{
  _id: ObjectId,
  userId: ObjectId | string,
  quotaSlot: number, // 0-24, enforces the per-user saved-search cap
  name: string,
  filters: {
    city?: string,
    locality?: string,
    state?: string,
    category?: ListingCategory,
    minRent?: number,
    maxRent?: number,
    amenities?: string[],
    furnishing?: "unfurnished" | "semi_furnished" | "furnished",
    tenantPreference?: string[],
    availableOnOrBefore?: string,
    bhk?: number,
    minAvailableBeds?: number,
    roomAvailable?: boolean,
    bedAvailable?: boolean,
    unitAvailable?: boolean,
    publisherType?: "owner" | "pg_manager",
    zeroBrokerageOnly?: boolean,
    q?: string
  },
  version: number,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: `{ userId: 1, updatedAt: -1, _id: -1 }`, unique `{ userId: 1, quotaSlot: 1 }`

The 25-search per-user limit is enforced by assigning each saved search one of 25 user-local quota slots inside the creation transaction. The unique user/slot index works across API processes; concurrent creates that race for the final slot produce one successful insert and one controlled `limit_reached` response. Deleting a saved search frees its slot. There is no separate counter or reservation document that can become orphaned after transaction failure.

Saved searches are limited to 25 per seeker in service logic. Updates use optimistic `version` matching; deletes are idempotent and ownership-scoped.

### 3.13 `contactRequests`

Indexes: unique partial `{ propertyId: 1, seekerId: 1, status: 1 }` for active requests, `{ ownerId: 1, status: 1, createdAt: -1 }`, `{ seekerId: 1, createdAt: -1 }`

Phase 6 status: implemented with seeker/owner/listing references, pending/accepted/declined/cancelled status, optional bounded message, phone/exact-address sharing approval flags, timestamps, and owner/seeker indexes. DTOs expose approval flags but not phone numbers or exact address values.

### 3.14 `conversations`

Indexes: unique `{ propertyId: 1, seekerId: 1, ownerId: 1 }`, `{ seekerId: 1, lastMessageAt: -1 }`, `{ ownerId: 1, lastMessageAt: -1 }`, `{ state: 1, lastMessageAt: -1 }`

Phase 6 status: implemented as listing-tied seeker/owner conversations with active/ended/blocked states, contact-request linkage, last-message timestamps, and per-user read state. Socket.IO rooms/fanout are deferred.

### 3.15 `messages`

```ts
{
  _id: ObjectId,
  conversationId: ObjectId,
  senderId: ObjectId,
  type: "text" | "quick_question" | "media" | "system",
  text?: string,
  quickQuestionKey?: "publisher_role_confirm" | "brokerage_confirm" | "availability_confirm" | "complete_monthly_cost" | "visit_request" | "exact_location_request",
  mediaId?: ObjectId,
  moderation: {
    flags: string[],
    advancePaymentDemand?: boolean,
    hiddenAt?: Date,
    hiddenBy?: ObjectId,
    reportIds: ObjectId[]
  },
  deliveredAt?: Date,
  readBy: { userId: ObjectId, readAt: Date }[],
  deletedAt?: Date,
  retainUntil?: Date,
  legalHoldId?: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: `{ conversationId: 1, createdAt: -1 }`, `{ senderId: 1, createdAt: -1 }`, `{ "moderation.flags": 1, createdAt: -1 }`, `{ "moderation.advancePaymentDemand": 1 }`, `{ retainUntil: 1 }`

Phase 6 status: implemented for text, quick-question, and server-created system message types with delivered/read metadata and deterministic advance-payment demand flags. Media messages, retention jobs, legal holds, and admin report-context redaction remain later work.

### 3.16 `visitRequests`

Indexes: `{ propertyId: 1, status: 1, createdAt: -1 }`, `{ seekerId: 1, status: 1, createdAt: -1 }`, `{ ownerId: 1, status: 1, finalTime: 1 }`, `{ finalTime: 1, status: 1 }`

Phase 6 status: implemented with requested/proposed/final visit windows, visitor count, notes, requested/accepted/proposed/cancelled/declined/completed states, outcome capture, and participant/owner indexes. Reminder scheduling and delivery are deferred.

### 3.17 `blocks`

Indexes: unique `{ blockerId: 1, blockedId: 1 }`, `{ blockedId: 1, createdAt: -1 }`

Phase 6 status: implemented as unique blocker/blocked user pairs. Creating a block marks existing conversations between the pair as blocked and prevents new contact requests or message sends.

### 3.18 `reports`

```ts
{
  _id: ObjectId,
  reporterId: ObjectId,
  targetType: "property" | "media" | "message" | "conversation" | "user" | "visit",
  targetId: ObjectId,
  category: "broker_pretending_owner" | "brokerage_demanded" | "fake_listing" | "duplicate_listing" | "incorrect_price_or_hidden_charges" | "property_unavailable" | "wrong_property_information" | "wrong_or_copied_photographs" | "advance_payment_requested" | "harassment_or_threat" | "unsafe_property_or_visit" | "spam" | "other",
  details?: string,
  attachmentMediaIds: ObjectId[],
  severity: 1 | 2 | 3 | 4 | 5,
  status: "submitted" | "triaged" | "investigating" | "action_taken" | "dismissed" | "escalated" | "closed",
  assigneeId?: ObjectId,
  decision?: string,
  decidedBy?: ObjectId,
  decidedAt?: Date,
  dueAt?: Date,
  retainUntil?: Date,
  legalHoldId?: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: `{ status: 1, severity: -1, createdAt: 1 }`, `{ targetType: 1, targetId: 1, status: 1 }`, `{ reporterId: 1, createdAt: -1 }`, `{ assigneeId: 1, status: 1, createdAt: 1 }`, `{ category: 1, createdAt: -1 }`, `{ retainUntil: 1 }`

### 3.19 `reviewDecisions`

```ts
{
  _id: ObjectId,
  targetType: "property" | "media" | "report" | "appeal" | "user",
  targetId: ObjectId,
  reviewerId: ObjectId,
  decision: "approve" | "request_changes" | "reject" | "approved" | "changes_required" | "rejected" | "hidden" | "suspended" | "restored" | "upheld" | "overturned",
  standardizedReason: "meets_policy" | "missing_or_unclear_information" | "photo_quality_issue" | "contact_info_in_text" | "brokerage_language_detected" | "prohibited_text_detected" | "duplicate_listing_signal" | "inconsistent_category_details" | "unsafe_or_fraud_risk" | "other_policy_issue" | string,
  notes?: string,
  fromStatus?: ListingState,
  toStatus?: ListingState,
  listingVersion?: number,
  correlationId?: string,
  beforeSummary?: Record<string, unknown>,
  afterSummary?: Record<string, unknown>,
  linkedDecisionId?: ObjectId,
  retainUntil?: Date,
  createdAt: Date
}
```

Indexes: `{ targetType: 1, targetId: 1, createdAt: -1 }`, `{ reviewerId: 1, createdAt: -1 }`, `{ targetType: 1, targetId: 1, decision: 1, createdAt: -1 }`, `{ retainUntil: 1 }`

Phase 3E listing review decisions use `approve`, `request_changes`, and `reject` as the API/persistence decision names while retaining earlier enum values for future/non-listing review compatibility. The persisted note is bounded to 1000 characters by the API contract and is not copied into listing audit metadata or logs.

### 3.19.1 `listingReviewDecisionIdempotencyKeys`

Durable idempotency records for `POST /api/v1/admin/listing-reviews/:id/decisions`.

```ts
{
  _id: ObjectId,
  key: string,
  actorId: ObjectId | string,
  listingId: ObjectId | string,
  requestFingerprint: string,
  status: "in_progress" | "stored",
  result?: ListingReviewDecisionStoredResult,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ key: 1 }`, `{ actorId: 1, listingId: 1, updatedAt: -1 }`

The request fingerprint covers actor, listing, endpoint, method, and the decision request body. Same-key identical retries replay stored success or stored error outcomes. Temporary `in_progress` duplicate-key races are retried by the service for a bounded convergence window. If the identical request is still in progress after that wait, the API returns retryable `REQUEST_IN_PROGRESS`; it is not a key conflict. Reusing a key for a different actor/listing/body returns `IDEMPOTENCY_CONFLICT`. The listing update, `reviewDecisions` insert, `listingAuditEvents` insert, and stored idempotency result are committed in one MongoDB transaction.

### 3.20 `appeals`

Indexes: `{ targetType: 1, targetId: 1, status: 1 }`, `{ appellantId: 1, createdAt: -1 }`, `{ status: 1, dueAt: 1 }`, `{ retainUntil: 1 }`

### 3.21 `notifications`

Indexes: `{ userId: 1, createdAt: -1 }`, `{ status: 1, nextAttemptAt: 1 }`, `{ eventType: 1, createdAt: -1 }`, `{ providerId: 1 }` sparse

Phase 6 status: implemented as queued notification records for contact, message, and visit events. Provider delivery IDs, retry scheduling, push templates, in-app notification center, and worker processing remain later work.

### 3.22 `supportTickets`

Indexes: `{ requesterId: 1, createdAt: -1 }`, `{ status: 1, priority: -1, updatedAt: 1 }`, `{ assigneeId: 1, status: 1 }`

### 3.23 `dataRequests`

Data export, correction, and deletion requests. Requester authentication is required where applicable; this is not property publisher document verification.

Indexes: `{ userId: 1, type: 1, createdAt: -1 }`, `{ status: 1, dueAt: 1 }`, `{ publicRequestTokenHash: 1 }` sparse

### 3.24 `auditLogs`

Append-only records for automated checks, moderation, role changes, exports, deletions, bans, suspensions, and sensitive actions.

Indexes: `{ actorId: 1, createdAt: -1 }`, `{ targetType: 1, targetId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`, `{ createdAt: -1 }`, `{ retainUntil: 1 }`

### 3.25 `featureFlags`

Indexes: unique `{ key: 1 }`, `{ enabled: 1 }`

### 3.26 `rateLimitCounters`

Indexes: unique `{ key: 1, windowStart: 1 }`, TTL `{ expiresAt: 1 }`

### 3.27 `otpAttempts` and `otpLocks`

Phase 2 OTP abuse-control records for hashed phone, device, and IP counters. Raw phone numbers and OTP codes are not stored.

`otpAttempts` indexes: `{ phoneHash: 1, at: -1 }`, `{ deviceHash: 1, at: -1 }`, `{ ipHash: 1, at: -1 }`, TTL `{ expiresAt: 1 }`

`otpLocks` indexes: unique `{ key: 1 }`, TTL `{ expiresAt: 1 }`

### 3.28 `analyticsEvents`

Privacy-safe event stream. No exact addresses, phone numbers, message bodies, sensitive attachment data, or free-form support text.

Indexes: `{ name: 1, occurredAt: -1 }`, `{ userId: 1, occurredAt: -1 }` sparse, `{ citySlug: 1, occurredAt: -1 }`

### 3.29 `requiredFieldMatrices`

Configurable backend-enforced required fields by category and workflow step. First-release matrices exclude document-verification fields.

Indexes: unique `{ category: 1, version: 1 }`, `{ category: 1, status: 1 }`

### 3.30 `publicFormSubmissions`

Owner onboarding and wait-list forms from the public website.

Indexes: `{ formType: 1, status: 1, createdAt: -1 }`, `{ citySlug: 1, formType: 1, createdAt: -1 }`, `{ phoneHash: 1 }` sparse, `{ emailHash: 1 }` sparse

### 3.31 `providerBudgets`

Provider-level spend targets and alert thresholds.

Indexes: unique `{ environment: 1, provider: 1 }`, `{ environment: 1, lastAlertPct: 1 }`

### 3.32 `legalHolds`

Indexes: `{ targetType: 1, targetId: 1, status: 1 }`, `{ status: 1, createdAt: -1 }`

### 3.33 `appConfigs`

Environment and runtime configuration that must not be hardcoded.

Indexes: unique `{ environment: 1, key: 1 }`
