# REST and Real-Time API Contracts

Owner-Direct Rental Marketplace

## 1. API Conventions

- Base path: `/api/v1`.
- Transport: HTTPS only.
- Auth: `Authorization: Bearer <provider identity token>` for protected routes. The initial token source is Firebase Authentication phone OTP.
- Admin auth: token plus platform admin role, MFA status, and optional allowlist. Phase 3E admin web uses bearer tokens as a transitional implementation and stores them only in browser session storage; production still requires server-managed admin session hardening with MFA/re-authentication before beta.
- OTP, map, media, and analytics integrations must be called through provider interfaces. Initial providers are Firebase Authentication phone OTP, Google Maps Platform, Cloudinary, Firebase Analytics, and Sentry.
- "OwnerDirect" is a temporary internal codename only. Public app name, package identifiers, URLs, support contacts, emergency contacts, and branding values come from configuration.
- Request ID: clients may send `X-Request-Id`; API always returns `X-Correlation-Id`.
- Idempotency: clients shall send `Idempotency-Key` for listing submission, visit decisions, reports, and destructive actions.
- Pagination: cursor pagination using `limit` and `cursor`.
- Envelope:

```ts
type ApiSuccess<T> = {
  ok: true;
  data: T;
  meta?: { cursor?: string; correlationId: string };
};

type ApiError = {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    correlationId: string;
  };
};
```

Common errors: `AUTH_REQUIRED`, `TOKEN_INVALID`, `AGE_DECLARATION_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `RATE_LIMITED`, `IDEMPOTENCY_CONFLICT`, `REQUEST_IN_PROGRESS`, `VERSION_CONFLICT`, `STATE_CONFLICT`, `UPLOAD_REJECTED`, `BLOCKED`, `SUSPENDED`, `INTERNAL_ERROR`.

Public release trust model:

- The first public release uses phone-verified self-declaration, not ownership-document verification.
- No public or hidden endpoint may require or accept ownership documents, identity documents, registry papers, electricity bills, property-tax receipts, lease agreements, Aadhaar, or authorization documents for listing publication.
- Public listing copy must use `self-declared_owner` or `self-declared_pg_manager`, `phone_verified`, `zero_brokerage_claimed`, and `availability_last_confirmed_at`. It must not use "Verified owner", "Ownership verified", "Property-control verified", or similar wording.
- Listing publication uses `draft -> automated_check -> live`, with manual-review branches for suspicious or high-risk listings.

Phase 3A implementation note:

- Phase 3A is private engineering foundation only. It supports private listing draft create/read/list/autosave and required-field matrix reads. It does not expose media upload, automated checks, publication, public search, map search, public listing detail, or moderation decisions.
- Listing draft create/autosave derives `ownerId`, `publisherRole`, `status`, declaration state, trust fields, and price calculations server-side. Clients cannot set those fields through mass assignment.
- Phase 3A accepts only private `draft` persistence. Autosave persistence is conditional on listing ID, owner ID, `draft` status, and the expected `version` in one atomic repository update. Requests that attempt to move a draft to `live`, review, or any non-draft state return `STATE_CONFLICT`; stale versions return `VERSION_CONFLICT`.

## 2. Public and Session APIs

| Method | Path                        | Auth           | Request                                                           | Response                                                     |
| ------ | --------------------------- | -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ |
| POST   | `/auth/otp/start`           | Public limited | `{ phoneNumber, device }`                                         | `{ requestId, resendAvailableAt, fictionalTestNumber }`      |
| POST   | `/session`                  | Required token | `{ language?, device, activeRole? }`                              | `{ user, permissions, requiredConsents, remoteConfig }`      |
| GET    | `/me`                       | User           | none                                                              | `{ user, profiles, preferences, consents }`                  |
| PATCH  | `/me`                       | User           | profile/preference patch                                          | `{ user }`                                                   |
| GET    | `/me/preferences`           | User           | none                                                              | `{ preferences }`                                            |
| PATCH  | `/me/preferences`           | User           | notification/language/privacy prefs                               | `{ preferences }`                                            |
| POST   | `/me/role`                  | User           | `{ activeRole }` where role is `seeker`, `owner`, or `pg_manager` | `{ user }`                                                   |
| POST   | `/me/age-declaration`       | User           | `{ confirmed18: true, consentVersion }`                           | `{ user }`                                                   |
| POST   | `/me/export`                | User           | idempotent request                                                | `{ dataRequest }`                                            |
| DELETE | `/me`                       | User           | `{ reason?, confirmationCode? }`                                  | `{ dataRequest }`                                            |
| POST   | `/public/deletion-requests` | Public         | `{ phoneOrEmail, appName, reason? }`                              | `{ requestId, nextStep }`                                    |
| GET    | `/health`                   | Public         | none                                                              | `{ status, version }`                                        |
| GET    | `/config/public`            | Public         | none                                                              | `{ appVersionPolicy, enabledCities, legalVersions }`         |
| GET    | `/config/brand`             | Public         | none                                                              | `{ appName, supportUrl, privacyUrl, termsUrl, deletionUrl }` |

`/auth/otp/start` performs application-side abuse checks before the mobile client invokes Firebase phone authentication. The API stores hashed phone, device, and IP counters only; raw phone numbers are transient request inputs. Local/development environments may mark configured Firebase fictional test numbers in the response so developers can use Firebase console test numbers without real SMS billing.

Self-service role switching is limited to seeker, owner, and PG manager. Moderator and administrator roles are operational roles and are never granted through mobile onboarding.

## 3. Locations

| Method | Path                                                 | Auth   | Request      | Response                                               |
| ------ | ---------------------------------------------------- | ------ | ------------ | ------------------------------------------------------ |
| GET    | `/locations/autocomplete?q=&types=&citySlug=&limit=` | Public | query params | `{ results: LocationSuggestion[] }`                    |
| GET    | `/cities/:slug`                                      | Public | none         | `{ city, activeMarket, serviceAreas, filterDefaults }` |
| GET    | `/landmarks?citySlug=&q=`                            | Public | query params | `{ landmarks }`                                        |
| GET    | `/service-areas?citySlug=`                           | Public | query params | `{ serviceAreas }`                                     |
| GET    | `/required-fields?category=`                         | User   | query params | Future full wizard contract                            |

## 4. Discovery

Phase 4 implements public discovery under `/api/v1` from the authoritative approved live listing representation only. Pending material revisions are never used for public results until approved.

| Method | Path                         | Auth   | Request                                            | Response                                                       |
| ------ | ---------------------------- | ------ | -------------------------------------------------- | -------------------------------------------------------------- |
| GET    | `/listings/discover`         | Public | query filters, `sort`, `limit`, `cursor`           | `{ results: PublicListingDto[], appliedFilters, nextCursor? }` |
| GET    | `/listings/search`           | Public | query filters, text `q`, `sort`, `limit`, `cursor` | `{ results: PublicListingDto[], appliedFilters, nextCursor? }` |
| GET    | `/listings/:id/public`       | Public | listing ID                                         | `{ listing: PublicListingDto & { media: PublicMediaDto[] } }`  |
| GET    | `/listings/:id/public/media` | Public | listing ID                                         | `{ results: PublicMediaDto[], coverPhoto? }`                   |
| GET    | `/listings/map`              | Public | filters plus bounding box or nearby radius         | `{ results: PublicMapPointDto[], appliedFilters }`             |
| POST   | `/me/favorites/:listingId`   | Seeker | none                                               | `{ favorite: FavoriteListingDto }`                             |
| DELETE | `/me/favorites/:listingId`   | Seeker | none                                               | `{ removed: true }`                                            |
| GET    | `/me/favorites`              | Seeker | `limit`, `cursor`                                  | `{ results: FavoriteListingDto[], nextCursor? }`               |
| POST   | `/me/saved-searches`         | Seeker | `{ name, filters }`                                | `{ savedSearch: SavedSearchDto }`                              |
| GET    | `/me/saved-searches`         | Seeker | none                                               | `{ results: SavedSearchDto[], limit }`                         |
| PATCH  | `/me/saved-searches/:id`     | Seeker | `{ expectedVersion, name?, filters? }`             | `{ savedSearch: SavedSearchDto }`                              |
| DELETE | `/me/saved-searches/:id`     | Seeker | none                                               | `{ removed: true }`                                            |

Public filters: `city`, `locality`, `state`, `category`, `minRent`, `maxRent`, `amenities`, `furnishing`, `tenantPreference`, `availableOnOrBefore`, `bhk`, `minAvailableBeds`, `roomAvailable`, `bedAvailable`, `unitAvailable`, `publisherType`, `zeroBrokerageOnly`, and text `q` for search/discover. Text search accepts bounded plain text only and is not executed as a user-controlled regular expression. `sort` is `newest`, `oldest`, or `relevance`; `/listings/search` defaults to relevance when `q` is supplied.

Cursor behavior: cursors are opaque base64url tokens containing only pagination metadata. Clients must not inspect or construct them. Malformed, oversized, or sort-mismatched cursors return `400 VALIDATION_FAILED`.

Map behavior: bounding boxes require `north`, `south`, `east`, and `west`; boxes where `west > east` are treated as antimeridian-spanning. Nearby search requires `latitude`, `longitude`, and `radiusKm`; radius is capped at 25 km. Map responses return only the existing approximate public point.

`PublicListingDto` includes only listing ID, category, `status=live`, title, safe description, public location label, city/locality/state, approximate coordinates, public cost fields, amenities, public details, safe policies, publisher type (`owner` or `pg_manager`), zero-brokerage indicator/label, cover photo, optional media, live timestamp, version, and updated timestamp. It excludes exact/private address lines, postal code, owner IDs, internal actor IDs, phone numbers, fingerprints/duplicate signals, provider asset/public IDs, auth/session data, audit events, internal evidence, pending revisions, moderation notes, and unpublished drafts.

Favorites are unique by seeker/listing. Adding/removing is idempotent. A favorite does not make a non-live listing accessible: if a favorited listing becomes non-live, `GET /me/favorites` returns `listing: null`, `hidden: true`, and `hiddenReason: "not_live"` for that row.

Saved searches persist only normalized validated filters, have bounded names, are owned by the seeker, are limited to 25 per user, and use optimistic `expectedVersion` on updates. Mongo enforces the per-user limit with unique user-local quota slots so concurrent creates across API processes cannot persist a 26th row; the losing request returns `400 VALIDATION_FAILED` with `limit` details. Deleting a saved search frees capacity. Saved-search alert delivery is deferred.

## 5. Owner Listings, Units, and Media

### 5.1 Phase 3A Private Draft API

Implemented under `/api/v1` for authenticated users whose active role is `owner` or `pg_manager`.

| Method | Path                              | Auth                                  | Request                                                                                 | Response                          |
| ------ | --------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------- |
| POST   | `/listings`                       | Owner/PG manager, age declared        | private draft payload with required `category`; optional `Idempotency-Key`              | `{ listing: OwnerListingDto }`    |
| GET    | `/listings/mine`                  | Owner/PG manager                      | none                                                                                    | `{ results: OwnerListingDto[] }`  |
| GET    | `/listings/:id`                   | Owning owner/PG manager               | none                                                                                    | `{ listing: OwnerListingDto }`    |
| PATCH  | `/listings/:id`                   | Owning owner/PG manager, age declared | autosave patch plus required `version`; optional `targetStatus` may only remain `draft` | `{ listing: OwnerListingDto }`    |
| GET    | `/listing-requirements/:category` | Owner/PG manager                      | category path param                                                                     | `{ matrix: RequiredFieldMatrix }` |

Phase 3A categories are `pg_hostel_bed`, `shared_room`, `independent_room`, `studio_1rk`, `flat`, and `independent_house`.

`OwnerListingDto` includes owner/internal draft data, `version`, timestamps, current `draft` status, derived `publisherRole`, and `missingRequiredFields: { key, labelKey }[]`. Missing required fields are informational for draft autosave and become authoritative submission blockers in a later publication endpoint.

`PublicListingDto`, `OwnerListingDto`, and `AdminListingDto` are separate DTO boundaries. Public DTO shaping excludes private/exact address fields and is not exposed through a public endpoint in Phase 3A. Phase 3A does not expose a runtime public mapper and must not manufacture `phoneVerified` trust state. Admin DTOs may omit automated-check summary while no check has run; they must not invent `riskScore: 0` or empty flags as a fake result.

The active Phase 3A required-field matrix is `phase3a-v1`. It includes backend-enforced rules for all approved categories and deliberately excludes ownership, identity, Aadhaar, registry, electricity bill, tax receipt, lease, authorization, and property-control document fields.

### 5.2 Phase 3B Private Draft Media API

Implemented under `/api/v1` for authenticated users whose active role is `owner` or `pg_manager`. Phase 3B is private media infrastructure only. It does not expose public media, public listing detail/search, listing publication, automated checks, manual moderation UI, mobile listing wizard, video, document upload, payments, chat, contact, or visits.

| Method | Path                           | Auth                                  | Request                                                                        | Response                                     |
| ------ | ------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| POST   | `/listings/:id/media/sign`     | Owning owner/PG manager, age declared | `{ fileName, mimeType, sizeBytes, guidedLabel? }`                              | `{ upload: SignedListingPhotoUpload }`       |
| POST   | `/listings/:id/media/complete` | Owning owner/PG manager, age declared | Cloudinary completion metadata plus original signed-upload timestamp/signature | `{ media: OwnerMediaDto }`                   |
| GET    | `/listings/:id/media`          | Owning owner/PG manager, age declared | none                                                                           | `{ results: OwnerMediaDto[], orderVersion }` |
| PATCH  | `/listings/:id/media/order`    | Owning owner/PG manager, age declared | `{ version, orderedMediaIds }`                                                 | `{ results: OwnerMediaDto[], orderVersion }` |
| DELETE | `/listings/:id/media/:mediaId` | Owning owner/PG manager, age declared | `Idempotency-Key` header required; optional `{ reason }` body                  | `{ removed: true }`                          |

Phase 3B media routes enforce `listing:manage`, active publisher role, age declaration, server-side listing ownership, and private `draft` state. Cross-owner access returns 404. Non-draft listing media changes return `STATE_CONFLICT`.

Signed uploads are generated server-side and scoped to a configured Cloudinary upload folder and server-generated public ID under the listing. Clients cannot choose arbitrary folders, transformations, resource types, overwrite targets, owner IDs, listing state, or trusted provider metadata. `CLOUDINARY_API_SECRET` is never returned to clients.

Allowed listing media is photo-only: `image/jpeg`, `image/png`, `image/webp`, and `image/avif`, with matching formats `jpg`, `jpeg`, `png`, `webp`, and `avif`. Video, PDF, SVG, and arbitrary documents are rejected. Byte sizes must be positive integers within `MEDIA_MAX_BYTES`; width and height must be positive bounded integers. Guided labels are `exterior`, `room`, `bathroom`, `kitchen`, `common_area`, `cover`, and `other`.

Upload completion verifies the original signed-upload parameters and TTL, verifies the Cloudinary upload response signature, inspects the remote resource through the media provider before trusting metadata, requires `resource_type=image`, validates public-ID folder scope, rejects mismatched/oversized/unsupported assets, prevents duplicate provider assets, and enforces `MEDIA_MAX_PHOTOS_PER_LISTING` through MongoDB guard state and unique active media slots. Concurrent completion of the same provider asset returns the same canonical media record only when it belongs to the same owner and listing; conflicting provider assets are rejected without exposing database details.

Create, reorder, and successful delete operations mutate the private listing media `orderVersion`. Stale reorder requests after upload completion or deletion return `VERSION_CONFLICT`.

DELETE stores durable idempotency records keyed by `Idempotency-Key` and a request fingerprint covering owner, listing, media ID, and request body. Replaying the same key/request after success returns the stored result without repeating provider deletion. Reusing a key for a different deletion request returns `IDEMPOTENCY_CONFLICT`. In-progress delete records carry a short lease so abandoned work can be reclaimed; transient provider or Mongo finalization failures mark the same request retryable instead of permanently storing a failure result.

Owner media DTOs include safe transformed thumbnail/display URLs, dimensions, byte count, MIME type, format, guided label, sort order, status, version, and timestamps. Owner/public/admin media DTO boundaries remain separate. Public media DTOs are contract-only in Phase 3B and no public media endpoint is exposed. DTOs never include API secrets, internal moderation notes, provider private responses, or private storage metadata.

Cloudinary delivery URLs use image transformations for thumbnail/display sizes with automatic quality and format. Cloudinary strips almost all embedded metadata from transformed image delivery by default when transformations are applied; this phase does not claim original upload metadata is stripped at rest.

### 5.3 Phase 3C Private Listing Submission API

Implemented under `/api/v1` for authenticated users whose active role is `owner` or `pg_manager`.

| Method | Path                   | Auth                                  | Request                                                                                                             | Response                                  |
| ------ | ---------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| POST   | `/listings/:id/submit` | Owning owner/PG manager, age declared | `Idempotency-Key` header plus `{ version, declarationAccepted: true, declarationTextVersion, termsAccepted: true }` | `{ submission: ListingSubmissionResult }` |

Submission additionally requires a phone-verified authenticated session, active owner/PG-manager role, listing ownership, private `draft` state, optimistic listing `version`, current bound `LISTING_DECLARATION_VERSION`/`LISTING_DECLARATION_TEXT`, current terms acceptance, complete backend-required fields for the category, zero-brokerage claim, and required ready guided listing photos.

The server derives or verifies user ID, phone verification, active role, publisher role, listing ownership, declaration timestamps, declaration text hash, declaration/terms versions, and hashed IP/device metadata. Clients cannot submit actor IDs, phone-verification status, ownership status, publisher trust fields, check decisions, state transitions, fingerprints, or audit values.

`ListingSubmissionResult` contains `listingId`, resulting `status`, `version`, `manualReviewRequired`, safe `reasonCodes`, owner-facing `messages`, `checkRunId`, `submittedAt`, and `updatedAt`. It must not expose exact/private address fields, fingerprint material, internal check evidence, hashed IP/device values, private moderation notes, provider secrets, or admin-only fields.

Supported Phase 3C transitions are:

- `draft -> automated_check -> live` for deterministic low-risk submissions.
- `draft -> automated_check -> manual_review` for suspicious or uncertain deterministic results.
- Validation failures remain `draft` and return `VALIDATION_FAILED` with safe reason codes.

Stable errors include `AUTH_REQUIRED`, `FORBIDDEN`, `AGE_DECLARATION_REQUIRED`, `NOT_FOUND`, `VALIDATION_FAILED`, `VERSION_CONFLICT`, `STATE_CONFLICT`, and `IDEMPOTENCY_CONFLICT`. Cross-owner access remains `404 NOT_FOUND`. Replaying the same `Idempotency-Key` and identical request replays the stored result for successful submissions and non-retryable state/version/not-found outcomes. Retryable validation failures, including missing required ready photos, persist check/audit attempt records but do not permanently store a submission idempotency result; after the authoritative listing/media snapshot is corrected, the same key and request can be retried safely. Reusing a stored key for a different request returns `409 IDEMPOTENCY_CONFLICT`.

Publication-critical decisions are made from one authoritative MongoDB transaction snapshot. The submit transaction reads ready media from MongoDB, increments the owner/hour submission-attempt counter, reserves or detects the HMAC duplicate fingerprint, runs deterministic checks, writes declaration/check/audit records, and commits the final state. Media create/reorder/delete mutations coordinate with publication by performing a guarded transactional write against the listing while it is still `draft`, so a media mutation that began while draft cannot commit after the listing becomes `live` or `manual_review`.

The built-in automated-check provider is deterministic and replaceable. Current real checks cover required-field completeness, required ready guided-photo coverage, exact normalized duplicate signals, repeated submission signals, brokerage/prohibited/fraud wording, prohibited document/evidence wording, contact information in listing text, implausible numeric values, category/detail inconsistencies, and basic ready-photo metadata such as tiny or extreme-aspect images. Phase 3C does not run AI moderation, OCR, computer vision, perceptual hashing, external content moderation, external ownership verification, or any fabricated risk/moderation score.

### 5.4 Phase 3D Mobile Listing Wizard

Implemented in `apps/mobile` for authenticated users whose active role is `owner` or `pg_manager`. Phase 3D is a mobile client implementation over the Phase 3A-3C private APIs; it does not introduce new trusted backend behavior or weaken existing server validation.

The mobile wizard steps are:

- Listing type: supported contract categories only.
- Location: private exact address fields plus separate public location/landmark label. Exact address is owner/private data and is not shown in review-success copy or public-facing messages.
- Rent and costs: base rent, deposit, maintenance, meal charge, utility charging fields, and contract-supported recurring charge fields where applicable.
- Property details: category-specific contract fields such as BHK, room type, sharing count, room count, bathrooms, furnishing, floor, size, availability date, and availability booleans.
- Amenities and policies: supported amenities, family/bachelor preference, parking, bathroom/kitchen/cooking/meals/visitor/curfew/house-rule fields, and zero-brokerage claim. Unsupported discriminatory policy fields are not added.
- Photos: Expo image picker selection, local raster validation when available, backend signed upload request, direct provider upload, backend completion, authoritative media re-fetch, guided labels, reorder, delete, retry, and media order-version conflict handling.
- Review and submit: owner-facing summary, missing required fields/photos, current declaration text/version, explicit declaration and terms acceptance, stable per-attempt idempotency key, duplicate-submit prevention, and safe result handling for `live`, `manual_review`, validation failure remaining in `draft`, version conflict, state conflict, idempotency conflict, authentication, and authorization errors.

Autosave uses optimistic listing versions. The mobile client debounces ordinary edits, allows only one in-flight autosave mutation per listing, coalesces edits made while a save is pending, and updates the local version only from successful authoritative server responses. `VERSION_CONFLICT` moves the wizard into a conflict state and asks the user to reload/resolve instead of overwriting server state. Failed saves remain retryable and are never displayed as saved.

Resume stores only a non-sensitive local reference to a known draft ID, category, version, step, and timestamp. Full draft data, private exact address, access tokens, provider signatures, and secrets are not stored as wizard resume payloads. On resume/reconnect, the server draft and media list are fetched as authoritative state. Because `/listings/mine` exists, Phase 3D can resume server drafts for the signed-in publisher; no insecure local draft-list workaround is used.

Phase 3D deliberately continues the low-friction posting decision. It does not add ownership-document, identity-document, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document upload UI or API calls.

### 5.5 Phase 3E Admin Listing Review API

Implemented under `/api/v1` for authenticated users with operational `moderator` or `administrator` roles. These routes are private admin APIs and do not expose public discovery/search or owner operations.

| Method | Path                                   | Auth            | Request                                                                                      | Response                                                                          |
| ------ | -------------------------------------- | --------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| GET    | `/admin/listing-reviews`               | Moderator/admin | Query: `status=pending`, optional `category`, optional automated `reasonCode`, `order=oldest | newest`, `limit`, `cursor`                                                        | `{ results: AdminListingReviewQueueItem[], nextCursor? }` |
| GET    | `/admin/listing-reviews/:id`           | Moderator/admin | none                                                                                         | `{ review: AdminListingReviewDetail }`                                            |
| POST   | `/admin/listing-reviews/:id/decisions` | Moderator/admin | `Idempotency-Key` header plus `{ decision, reasonCode, note?, expectedVersion }`             | `{ decision: AdminReviewDecisionRecord, listing: AdminReviewDecisionListingDto }` |

The active review queue returns initial submissions whose authoritative listing state is `manual_review` and Phase 3F live listings whose active pending revision is `manual_review`. It supports cursor pagination with stable oldest/newest ordering and may be filtered by listing category or safe automated-check reason code. The authoritative queue timestamp is `pendingRevision.submittedAt` for material-edit reviews and listing `submittedAt` with the existing safe fallback for initial submissions; cursor filtering, oldest/newest sorting, limit+1 pagination, and next-cursor generation all use that same effective timestamp with deterministic `_id` tie-breaking. Category filtering uses `pendingRevision.category` for material reviews and listing `category` for initial reviews. The reason filter matches only when the listing's authoritative `latestAutomatedCheckRunId` points to a check containing that reason; old check runs do not qualify the listing. Mongo applies the reason filter with an aggregation over the indexed review queue, stable effective-time sort/cursor match, conversion of each candidate listing's latest check ID to `ObjectId`, and a bounded `$lookup` to that single latest check. It does not load a global set of automated-check IDs into application memory. Malformed, invalid-date, invalid-ID, or structurally invalid cursors return `400 VALIDATION_FAILED` instead of restarting pagination. Queue DTOs include listing ID, review category/title, public location label/city/locality only, current version, timestamps, publisher role/phone-verification summary, safe check reason codes/messages, and guided-photo counts/cover thumbnail.

Review detail includes the private owner/internal listing draft fields required for moderation, publisher declaration summary, guided-photo metadata/display URLs, safe automated-check reason codes/messages, current state/version, prior review decisions, and `reviewKind` (`initial_submission` or `material_edit`). Material-edit detail shows the proposed pending revision as the review listing and includes a bounded `changedFields` before/after summary plus revision/base-version identifiers. Exact/private address can appear only in this protected detail response; changed-field summaries redact private address and precise geo values to presence/change indicators. Queue, decision response, and public responses must not expose exact/private address data. Review DTOs must not expose raw duplicate fingerprints, automated-check evidence blobs, IP/device hashes, provider credentials, raw authentication tokens, Cloudinary secret material, provider asset IDs/public IDs, owner IDs, staff actor IDs, masked phone numbers, unrestricted staff-only notes unrelated to this decision, or unnecessary personal data.

Supported Phase 3E decisions are:

- `approve` with reason `meets_policy`, transitioning `manual_review -> live`.
- `request_changes` with a non-approval standardized reason, transitioning `manual_review -> changes_required`.
- `reject` with a non-approval standardized reason, transitioning `manual_review -> rejected`.

Implemented standardized reason codes are `meets_policy`, `missing_or_unclear_information`, `photo_quality_issue`, `contact_info_in_text`, `brokerage_language_detected`, `prohibited_text_detected`, `duplicate_listing_signal`, `inconsistent_category_details`, `unsafe_or_fraud_risk`, and `other_policy_issue`. Moderator notes are optional, bounded to 1000 characters, and are stored only with the review decision, not in logs or public DTOs.

Decision submission is atomic and concurrency-safe. The API requires an `Idempotency-Key`, validates the expected listing version, and accepts only `manual_review` as the source state. Same-key identical retries replay or safely converge on the stored result, including temporary duplicate-key/in-progress races. If the identical request is still in progress after the bounded convergence wait, the API returns retryable `409 REQUEST_IN_PROGRESS`; it does not label the identical request as `IDEMPOTENCY_CONFLICT`. Same-key reuse for a different actor/listing/body returns `IDEMPOTENCY_CONFLICT`. Stale versions return `VERSION_CONFLICT`; invalid source states return `STATE_CONFLICT`. The Mongo repository commits the listing state/version update, immutable `reviewDecisions` record, listing audit event, and decision idempotency result in one transaction.

For initial submissions, decisions transition `manual_review -> live`, `manual_review -> changes_required`, or `manual_review -> rejected`. For material edits, the listing itself remains `live`: approval atomically replaces the live representation with the pending revision and clears `pendingRevision`; request-changes/rejection updates only `pendingRevision.status` to `changes_required` or `rejected` and preserves the previously approved live representation. Stale decisions cannot approve a superseded revision because the expected listing version and active pending revision identity are checked in the same transaction.

Phase 3E deliberately does not implement owner listing operations, public discovery/search/detail/map/media integration, reports/appeals, broader trust-and-fraud tooling, property-proof or identity-document uploads, or any Aadhaar/registry/lease/bill/tax/authorization-document flow.

### 5.6 Phase 3F Safe Listing Edit API

Implemented under `/api/v1` for authenticated owners or PG managers with active publisher role and listing ownership. Mutating routes require age declaration; edit submission also requires `Idempotency-Key`.

| Method | Path                                     | Auth             | Request                                                                                    | Response                                           |
| ------ | ---------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| GET    | `/listings/:id/edit-state`               | Owner/PG manager | none                                                                                       | `{ listing: OwnerListingDto, mediaOrderVersion }`  |
| POST   | `/listings/:id/edit`                     | Owner/PG manager | `Idempotency-Key` plus `{ expectedVersion, expectedMediaOrderVersion?, category?, patch }` | `{ edit: ListingEditSubmitResult }`                |
| GET    | `/listings/:id/revisions/pending`        | Owner/PG manager | none                                                                                       | `{ pendingRevision: OwnerPendingListingRevisionDto | null }` |
| POST   | `/listings/:id/revisions/pending/cancel` | Owner/PG manager | `{ expectedVersion }`                                                                      | `{ listing: OwnerListingDto }`                     |

The authoritative edit classifier is backend-only. Classification is:

| Class                             | Fields                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Harmless operational/availability | `details.availabilityDate`, `details.availableBeds`, `details.bedAvailable`, `details.roomAvailable`, `details.unitAvailable`, `units.*.availableBeds`, `units.*.availabilityDate`, `units.*.status`                                                                                                                        |
| Material                          | `category`, `title`, `description`, public and private `location.*`, `cost.*`, `amenities`, all non-harmless `details.*`, `policies.*`, all non-harmless `units.*`, `zeroBrokerageClaimed` when it remains `true`, and guided-photo/media changes                                                                           |
| Prohibited/unsupported            | `zeroBrokerageClaimed` changed away from `true`; owner/manager/actor/status/version/trust/provider/fingerprint/review/audit fields; ownership-document, identity-document, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document fields; guided-photo/media changes on live listings in Phase 3F |

Supported Phase 3F transitions are:

- Harmless live edit: `live -> live`, version increments, no review.
- Low-risk material edit: `live -> automated_check -> live`, where the live representation is replaced only after deterministic checks pass.
- Suspicious material edit: listing remains `live`, `pendingRevision.status=manual_review`, and admin review decides the revision.
- Correction-required material edit: listing remains `live`, `pendingRevision.status=changes_required`.
- Admin approval of a material revision: pending revision atomically replaces the live representation, pending revision clears, listing remains `live`.
- Admin request-changes/rejection of a material revision: previously approved live representation is preserved and pending revision becomes `changes_required` or `rejected`.

Edit submission reuses Phase 3C deterministic required-field, guided-photo, duplicate/spam, prohibited-text, contact-info, numeric, category-consistency, and photo-metadata checks with `trigger=edit`. For material edits, the backend builds the proposed revision fingerprint with `LISTING_FINGERPRINT_PEPPER` and existing domain-separated HMAC utilities, queries duplicate guards in the same transaction/snapshot, excludes the current listing from exact matches, records the attempt in the existing rolling 60-minute ledger, and passes real `exactFingerprintMatches` and `recentSubmissionAttemptsLastHour` values to the deterministic provider. Pending revisions may temporarily update the internal duplicate guard; approval keeps that guard with the approved revision, while cancellation/request-changes/rejection restores the prior internal guard so the approved live representation remains authoritative. Owner-facing DTOs contain safe reason codes/messages, pending status, revision/base versions, and bounded changed-field summaries. They do not expose fingerprints, raw evidence, provider IDs, tokens, IP/device hashes, private audit metadata, or unrestricted private data. Private address changes in changed-field summaries are represented as redacted presence/change summaries, and phone/email-like text in summaries is redacted.

Media coordination remains conservative in Phase 3F: Phase 3B create/delete/reorder routes remain draft-only, so guided-photo changes on live listings are material but unsupported. `POST /listings/:id/edit` may include `expectedMediaOrderVersion`; stale media snapshots return `VERSION_CONFLICT`.

### 5.7 Phase 5 Owner Operations and Inventory API

Implemented under `/api/v1` for authenticated owners or PG managers with active publisher role and listing ownership. Mutating routes require age declaration and optimistic versions.

| Method | Path                          | Auth             | Request                                                                                                                                        | Response                               |
| ------ | ----------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| GET    | `/listings/owner-dashboard`   | Owner/PG manager | none                                                                                                                                           | `{ totals, metrics, listings }`        |
| POST   | `/listings/:id/pause`         | Owner/PG manager | `{ expectedVersion, reason? }`                                                                                                                 | `{ listing: OwnerListingDto }`         |
| POST   | `/listings/:id/renew`         | Owner/PG manager | `{ expectedVersion, availabilityDate?, reason? }`                                                                                              | `{ listing: OwnerListingDto }`         |
| POST   | `/listings/:id/mark-rented`   | Owner/PG manager | `{ expectedVersion, reason? }`                                                                                                                 | `{ listing: OwnerListingDto }`         |
| POST   | `/listings/:id/republish`     | Owner/PG manager | `{ expectedVersion, availabilityDate?, reason? }`                                                                                              | `{ listing: OwnerListingDto }`         |
| GET    | `/listings/:id/units`         | Owner/PG manager | none                                                                                                                                           | `{ results: OwnerInventoryUnitDto[] }` |
| POST   | `/listings/:id/units`         | Owner/PG manager | `{ expectedListingVersion, status, roomType?, occupancy?, totalBeds?, availableBeds?, rentOverrideRupees?, availabilityDate?, genderPolicy? }` | `{ unit: OwnerInventoryUnitDto }`      |
| PATCH  | `/listings/:id/units/:unitId` | Owner/PG manager | `{ expectedVersion, status?, roomType?, occupancy?, totalBeds?, availableBeds?, rentOverrideRupees?, availabilityDate?, genderPolicy? }`       | `{ unit: OwnerInventoryUnitDto }`      |
| DELETE | `/listings/:id/units/:unitId` | Owner/PG manager | none                                                                                                                                           | `{ removed: true }`                    |

Supported owner operation source states are:

- `pause`: `live -> paused`
- `renew`: `live -> live` or `expired -> live`
- `mark_rented`: `live|paused|expired -> occupied`
- `republish`: `paused|occupied|expired -> live`

`renew` and `republish` record `freshness.lastConfirmedAt`, set the next confirmation due date, and may update the public availability date. `pause`, `occupied`, and `expired` listings are excluded from Phase 4 public search/detail/map/favorites visibility because public discovery remains `status=live` only.

Inventory units are owner-scoped and listing-scoped. Cross-owner access returns `404 NOT_FOUND`; stale listing or unit versions return `VERSION_CONFLICT`; unsupported listing states return `STATE_CONFLICT`. Inventory unit fields are operational availability data only and do not accept ownership, identity, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document fields.

The Phase 5 worker-facing stale suppression job expires live listings whose `freshness.nextConfirmationDueAt` is due, writes an audit event, and preserves prior owner data privately. Public listing DTOs may expose only `availabilityLastConfirmedAt` and `freshnessStatus` (`fresh`, `confirmation_due`, or `stale_suppressed`) and must continue excluding exact/private address, owner IDs, provider IDs/public IDs, fingerprints, moderation notes, and pending revisions.

Owner dashboard `metrics` is a leads shell in Phase 5. It exposes zero/default counters until Phase 6 contact/chat/visit records exist; no fake leads or mock production interactions are generated.

### 5.8 Future Phase 3+ Listing, Units, and Media API

The following legacy/planned contracts remain planned or superseded by current `/listings/*` routes and are not implemented by Phase 3A through Phase 5:

| Method | Path                                           | Auth                   | Request                         | Response                         |
| ------ | ---------------------------------------------- | ---------------------- | ------------------------------- | -------------------------------- |
| POST   | `/properties`                                  | Owner/PG manager       | initial listing draft           | `{ property: OwnerPropertyDto }` |
| GET    | `/owner/properties`                            | Owner/PG manager       | status/cursor                   | `{ results, nextCursor }`        |
| GET    | `/properties/:id/owner`                        | Owner/PG manager       | none                            | `{ property: OwnerPropertyDto }` |
| PATCH  | `/properties/:id`                              | Owner/PG manager       | draft/edit patch plus `version` | `{ property, reviewRequired }`   |
| DELETE | `/properties/:id`                              | Owner/admin            | confirmation                    | `{ removed: true }`              |
| GET    | `/properties/:id/automated-checks/latest`      | Owner/PG manager/admin | none                            | `{ automatedCheck }`             |
| POST   | `/admin/properties/:id/automated-checks/retry` | Moderator/admin        | `{ reason }`                    | `{ automatedCheck, property }`   |
| POST   | `/properties/:id/pause`                        | Owner/PG manager       | reason                          | `{ property }`                   |
| POST   | `/properties/:id/renew`                        | Owner/PG manager       | availability confirmation       | `{ property }`                   |
| POST   | `/properties/:id/mark-rented`                  | Owner/PG manager       | outcome and date                | `{ property }`                   |
| POST   | `/properties/:id/republish`                    | Owner/PG manager       | version                         | `{ property }`                   |
| POST   | `/properties/:id/units`                        | Owner/PG manager       | unit payload                    | `{ unit }`                       |
| PATCH  | `/properties/:id/units/:unitId`                | Owner/PG manager       | unit patch plus version         | `{ unit }`                       |
| DELETE | `/properties/:id/units/:unitId`                | Owner/PG manager       | none                            | `{ removed: true }`              |
| POST   | `/media/:id/report`                            | User                   | report category/details         | `{ report }`                     |

Public listing media contracts shall reject video upload in the first public release. The schema and media provider may remain video-ready for future releases, but no public mobile screen or endpoint flow should expose listing video.

`/media/sign` accepts only approved first-release purposes: `listing_public_photo`, `report_attachment`, `support_attachment`, and `avatar`. It must reject ownership, identity, property-control, registry, bill, tax, lease, Aadhaar, and authorization-document purposes because document-based verification is intentionally outside the first public release.

## 6. Contact, Chat, Blocks, and Visits

Phase 6 implements these flows as REST-first APIs. Notification records are persisted for contact, chat, and visit events, but production push/in-app delivery workers and Socket.IO fanout remain deferred. All Phase 6 DTOs keep phone numbers and exact addresses out of responses; contact acceptance stores only bounded share-approval flags.

| Method | Path                            | Auth              | Request                                            | Response                            |
| ------ | ------------------------------- | ----------------- | -------------------------------------------------- | ----------------------------------- |
| POST   | `/contact-requests`             | Seeker            | `{ propertyId, message?, requestPhoneReveal? }`    | `{ contactRequest, conversation? }` |
| PATCH  | `/contact-requests/:id/accept`  | Owner/PG manager  | optional shared fields                             | `{ contactRequest, conversation }`  |
| PATCH  | `/contact-requests/:id/decline` | Owner/PG manager  | reason                                             | `{ contactRequest }`                |
| GET    | `/conversations`                | User              | cursor/state                                       | `{ results, nextCursor }`           |
| POST   | `/conversations`                | Seeker            | `{ propertyId, initialMessage? }`                  | `{ conversation }`                  |
| GET    | `/conversations/:id`            | Participant/admin | none                                               | `{ conversation }`                  |
| GET    | `/conversations/:id/messages`   | Participant/admin | cursor                                             | `{ messages, nextCursor }`          |
| POST   | `/conversations/:id/messages`   | Participant       | `{ type, text?, mediaId?, quickQuestionKey? }`     | `{ message }`                       |
| PATCH  | `/conversations/:id/read`       | Participant       | `{ lastReadMessageId }`                            | `{ conversation }`                  |
| POST   | `/conversations/:id/end`        | Participant       | reason                                             | `{ conversation }`                  |
| POST   | `/blocks`                       | User              | `{ blockedUserId, reason? }`                       | `{ block }`                         |
| DELETE | `/blocks/:blockedUserId`        | User              | none                                               | `{ removed: true }`                 |
| POST   | `/visits`                       | Seeker            | `{ propertyId, dateWindows, visitorCount, note? }` | `{ visit }`                         |
| PATCH  | `/visits/:id/accept`            | Owner/PG manager  | `{ finalTime }`                                    | `{ visit }`                         |
| PATCH  | `/visits/:id/propose`           | Owner/PG manager  | `{ proposedWindows, note? }`                       | `{ visit }`                         |
| PATCH  | `/visits/:id/cancel`            | Participant       | `{ reason }`                                       | `{ visit }`                         |
| PATCH  | `/visits/:id/complete`          | Participant/admin | `{ completedAt }`                                  | `{ visit }`                         |
| POST   | `/visits/:id/outcome`           | Participant       | `{ outcome, note? }`                               | `{ visit }`                         |

Quick question keys are: `publisher_role_confirm`, `brokerage_confirm`, `availability_confirm`, `complete_monthly_cost`, `visit_request`, and `exact_location_request`. Rendered text is localized client-side/server-side from approved translation keys:

- Are you the property owner or PG manager?
- Do you charge any brokerage?
- Is the property still available?
- What is the complete monthly cost?
- Can I visit the property?
- Can you share the exact location?

The property detail, chat, and visit APIs must include the configured safety warning text for display: "Never pay rent, deposit, token money or booking charges before inspecting the property and confirming the person's authority."

Visit decision endpoints (`accept`, `propose`, `cancel`, `complete`, and `outcome`) require `Idempotency-Key`. Phase 6 validates the key and constrains state transitions; durable replay storage for visit decisions can be hardened with the future notification/worker retry layer if external side effects are added.

## 7. Trust, Reports, Support, Privacy

| Method | Path                             | Auth                  | Request                                                   | Response                          |
| ------ | -------------------------------- | --------------------- | --------------------------------------------------------- | --------------------------------- |
| GET    | `/properties/:id/trust`          | Public                | none                                                      | `{ trustSignals, safetyWarning }` |
| POST   | `/reports`                       | User                  | `{ targetType, targetId, category, details?, mediaIds? }` | `{ report }`                      |
| GET    | `/reports/:id`                   | Reporter/admin        | none                                                      | `{ report }`                      |
| POST   | `/support/tickets`               | User/public limited   | category/message/attachments                              | `{ ticket }`                      |
| GET    | `/support/tickets`               | User/admin            | cursor                                                    | `{ results, nextCursor }`         |
| GET    | `/support/tickets/:id`           | Owner/admin/requester | none                                                      | `{ ticket }`                      |
| POST   | `/privacy/consents`              | User                  | consent grant/withdraw                                    | `{ consentRecord }`               |
| GET    | `/privacy/data-requests/:id`     | User/admin            | none                                                      | `{ dataRequest }`                 |
| POST   | `/public/forms/owner-onboarding` | Public                | consented owner lead payload                              | `{ submissionId, status }`        |
| POST   | `/public/forms/waitlist`         | Public                | consented city/locality interest payload                  | `{ submissionId, status }`        |

Report categories are: `broker_pretending_owner`, `brokerage_demanded`, `fake_listing`, `duplicate_listing`, `incorrect_price_or_hidden_charges`, `property_unavailable`, `wrong_property_information`, `wrong_or_copied_photographs`, `advance_payment_requested`, `harassment_or_threat`, `unsafe_property_or_visit`, `spam`, and `other`.

## 8. Admin APIs

| Method | Path                                   | Auth                    | Request                               | Response                                   |
| ------ | -------------------------------------- | ----------------------- | ------------------------------------- | ------------------------------------------ |
| GET    | `/admin/overview`                      | Admin/moderator         | city/date filters                     | dashboard metrics                          |
| GET    | `/admin/listing-reviews`               | Admin/moderator         | status/category/reason/order/cursor   | Phase 3E/3F listing or material-edit queue |
| GET    | `/admin/listing-reviews/:id`           | Admin/moderator         | none                                  | Phase 3E/3F review detail                  |
| POST   | `/admin/listing-reviews/:id/decisions` | Moderator/admin         | idempotent decision, reason, note     | Phase 3E/3F review decision and listing    |
| GET    | `/admin/users`                         | Admin                   | filters/cursor                        | users                                      |
| GET    | `/admin/users/:id`                     | Admin/moderator limited | none                                  | admin user DTO                             |
| PATCH  | `/admin/users/:id/status`              | Admin                   | status/reason                         | user                                       |
| PATCH  | `/admin/users/:id/roles`               | Admin                   | roles/reason                          | user                                       |
| GET    | `/admin/reports`                       | Moderator/admin         | filters/cursor                        | reports                                    |
| PATCH  | `/admin/reports/:id`                   | Moderator/admin         | assignment/status/decision            | report                                     |
| GET    | `/admin/conversations/:id`             | Moderator/admin         | report-linked only by default         | minimum necessary message context          |
| GET    | `/admin/locations`                     | Admin                   | filters                               | locations                                  |
| POST   | `/admin/locations`                     | Admin                   | location payload                      | location                                   |
| PATCH  | `/admin/locations/:id`                 | Admin                   | patch                                 | location                                   |
| GET    | `/admin/notifications/templates`       | Admin                   | none                                  | templates                                  |
| PATCH  | `/admin/notifications/templates/:id`   | Admin                   | localized template patch              | template                                   |
| GET    | `/admin/public-form-submissions`       | Admin/support           | filters/cursor                        | owner onboarding and wait-list submissions |
| PATCH  | `/admin/public-form-submissions/:id`   | Admin/support           | status/assignment patch               | submission                                 |
| GET    | `/admin/support/tickets`               | Support/admin           | filters/cursor                        | tickets                                    |
| PATCH  | `/admin/support/tickets/:id`           | Support/admin           | status/assignment/notes               | ticket                                     |
| GET    | `/admin/feature-flags`                 | Admin                   | none                                  | flags                                      |
| PATCH  | `/admin/feature-flags/:key`            | Admin                   | flag config                           | flag                                       |
| GET    | `/admin/audit`                         | Admin                   | filters/cursor                        | audit entries                              |
| GET    | `/admin/data-requests`                 | Admin/privacy           | filters/cursor                        | data requests                              |
| PATCH  | `/admin/data-requests/:id`             | Admin/privacy           | status/result                         | data request                               |
| GET    | `/admin/provider-budgets`              | Admin                   | environment/provider filters          | provider budget status                     |
| PATCH  | `/admin/provider-budgets/:id`          | Admin                   | budget, thresholds, emergency ceiling | provider budget                            |
| GET    | `/admin/required-field-matrices`       | Admin                   | category/status filters               | required-field matrices                    |
| PATCH  | `/admin/required-field-matrices/:id`   | Admin                   | backend validation matrix             | required-field matrix                      |

Implemented Phase 3E listing-review reason codes are: `meets_policy`, `missing_or_unclear_information`, `photo_quality_issue`, `contact_info_in_text`, `brokerage_language_detected`, `prohibited_text_detected`, `duplicate_listing_signal`, `inconsistent_category_details`, `unsafe_or_fraud_risk`, and `other_policy_issue`. Later report, appeal, and broad trust-and-fraud operations may add separate reason vocabularies.

Automated risk signals are: `repeated_broker_reports`, `many_unrelated_properties_or_cities`, `duplicate_address_photos_or_description`, `brokerage_commission_or_service_fee_language`, `phone_numbers_inside_images`, `multiple_suspicious_accounts_same_device`, `advance_payment_demands_in_chat`, and `frequent_listing_deletion_and_reposting`.

Supported listing status transitions for full Phase 3+:

- `draft -> automated_check -> live`
- `automated_check -> manual_review`
- `manual_review -> live`
- `manual_review -> changes_required`
- `manual_review -> rejected`
- `live -> automated_check -> live` for low-risk material edits after checks pass
- `live + pendingRevision.manual_review -> live` on material-edit approval
- `live + pendingRevision.manual_review -> live + pendingRevision.changes_required`
- `live + pendingRevision.manual_review -> live + pendingRevision.rejected`
- `changes_required -> automated_check`
- `live -> reported`
- `live -> hidden`
- `live -> suspended`
- `live -> occupied`
- `live -> expired`
- `live -> paused`

Phase 3A exposes only private draft create/read/list/autosave. Phase 3C implements submission transitions from draft through automated checks. Phase 3E implements initial-submission `manual_review -> live`, `manual_review -> changes_required`, and `manual_review -> rejected` admin decision transitions. Phase 3F implements live harmless edits, material-edit pending revisions, and material-edit admin approval/request-changes/rejection while keeping the prior live representation available until approval.

## 9. Real-Time Socket.IO Contracts

### 9.1 Connection

Client connects with:

```ts
io(API_URL, {
  auth: { token: providerIdentityToken },
  transports: ['websocket'],
});
```

Server validates token, user status, roles, and socket permissions. Suspended/banned/deleted users are rejected.

### 9.2 Client to Server Events

| Event                | Payload                                                                         | Authorization                   | Ack                         |
| -------------------- | ------------------------------------------------------------------------------- | ------------------------------- | --------------------------- |
| `conversation:join`  | `{ conversationId }`                                                            | Participant or authorized admin | `{ ok, conversationState }` |
| `conversation:leave` | `{ conversationId }`                                                            | Participant                     | `{ ok }`                    |
| `message:send`       | `{ conversationId, clientMessageId, type, text?, mediaId?, quickQuestionKey? }` | Participant, not blocked        | `{ ok, message              | error }` |
| `message:read`       | `{ conversationId, lastReadMessageId }`                                         | Participant                     | `{ ok, unreadCount }`       |
| `typing:start`       | `{ conversationId }`                                                            | Participant                     | `{ ok }`                    |
| `typing:stop`        | `{ conversationId }`                                                            | Participant                     | `{ ok }`                    |
| `lead:subscribe`     | `{ ownerId }`                                                                   | Owner/PG manager for self       | `{ ok }`                    |

### 9.3 Server to Client Events

| Event                     | Payload                                                 |
| ------------------------- | ------------------------------------------------------- |
| `message:new`             | `{ conversationId, message }`                           |
| `message:delivered`       | `{ conversationId, messageId, deliveredAt }`            |
| `message:read`            | `{ conversationId, userId, lastReadMessageId, readAt }` |
| `typing:update`           | `{ conversationId, userId, typing }`                    |
| `conversation:updated`    | `{ conversation }`                                      |
| `contact-request:updated` | `{ contactRequest }`                                    |
| `visit:updated`           | `{ visit }`                                             |
| `lead:updated`            | `{ propertyId, leadSummary }`                           |
| `notification:new`        | `{ notification }`                                      |
| `user:restricted`         | `{ status, reasonCode }`                                |

### 9.4 Real-Time Rules

- Every event must re-check membership or ownership server-side.
- Events must not expose masked phone numbers before contact acceptance, exact addresses before approved contact/visit release, message bodies to unauthorized admins, support attachments, or admin notes.
- Blocked participants cannot send messages or contact requests.
- Message writes must also be available through REST for reliability and testability.
- Socket acks must use the same machine-readable error codes as REST.

## 10. Budget and Support Contract Rules

- Provider budget alerts are generated at 50%, 75%, 90%, and 100% of configured budget.
- Initial production infrastructure budget target is INR 5,000 per month.
- Emergency spending ceilings are configurable per provider and environment.
- Critical services shall not silently disable when limits are reached; the system alerts operators and applies abuse controls.
- Support hours are 9:00 AM to 8:00 PM IST every day.
- Critical safety reports are prioritized within one hour during support hours.
- Support addresses and emergency contacts are configuration values, not hardcoded API constants.
