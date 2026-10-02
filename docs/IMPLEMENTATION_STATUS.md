# Implementation Status

Updated: 2026-09-23

## Phase 1 completion checklist

- [x] pnpm/Turborepo workspace and strict TypeScript baseline
- [x] Expo Router mobile shell with accessible light tokens, English/Hindi structure, error boundary, and reusable loading/empty/error states
- [x] Express `/api/v1` foundation and health endpoint
- [x] Environment schema, Mongoose lifecycle, JSON envelopes, correlation IDs, errors, logging redaction, Helmet, CORS, payload caps, rate-limit baseline, and graceful shutdown
- [x] Authentication provider boundary, Firebase adapter seam, explicitly gated development adapter, roles, permissions, and middleware tests
- [x] Protected administration routing shell and API integration seam
- [x] Public compliance routes, all visibly marked provisional for legal review
- [x] Shared contracts/configuration/UI/testing packages
- [x] Local MongoDB/Redis Compose file, CI, dependency audit, and Gitleaks secret scanning
- [x] Safe environment examples and Windows-compatible setup guidance
- [x] Dependency installation and automated gates re-ran successfully for Phase 2 after approved npm/network access and filesystem access for Vite/Expo build tooling.

## Architecture implemented

The repository separates untrusted clients (`mobile`, `admin`, `public-web`), the Express API, and shared contracts/configuration/UI/test support. Zod owns boundary and environment schemas. API middleware supplies correlation, hardening, limits, authentication, authorization, and normalized errors. Mongoose connection lifecycle is isolated from app construction so HTTP tests require no database. Provider authentication is interface-driven; development auth is constructor-gated against production.

Configuration is environment-specific. The mobile uses Expo/EAS development, staging, and production profiles. Public names, identifiers, URLs, contacts, credentials, CORS origins, database endpoints, limits, and budget values remain configuration.

## Validation status

Phase 2 validation ran successfully on 2026-09-11: frozen install, lint, typecheck, tests, web/export build, high-severity audit, and `git diff --check` completed. The audit reported moderate findings only and no high or critical vulnerabilities at the requested threshold.

## Known limitations

- Admin listing review is implemented for Phase 3E, but full staff MFA enrollment/re-authentication workflows, secure server-managed admin web sessions/cookies, and broader trust-and-safety operations remain later operational hardening items before beta. The current admin web uses bearer tokens supplied by staff and stores them only in browser session storage as a transitional limitation.
- Public onboarding, wait-list, support, grievance, and deletion submission APIs/forms are not implemented; pages explain their current availability without simulating submission.
- Legal text is deliberately brief and provisional pending professional review.
- Redis is available locally for future scale/queues but is not connected by Phase 1 runtime code.
- Workers, provider integrations beyond Cloudinary media, and later marketplace workflows remain later backlog phases.
- Current Expo SDK 55 was installed and physically validated on Android after Phase 2. Expo/store compatibility must still be revalidated again before store submission.

## Recommended Phase 2 scope

Proceed only with the approved Phase 2 authentication, profiles, roles, consent, age declaration, session security, and account deletion baseline: integrate Firebase phone OTP through the provider interface; persist users and consent versions; enforce server-side status/RBAC/object access; implement admin MFA/session controls and audit events; and build real loading/error/permission states and integration/security tests. Do not add identity/property documents, property-control badges, evidence queues, listings, or other later-phase features.

## Phase 2 implementation status

- [x] Expo SDK 55 mobile config references the Android `google-services.json` and iOS `GoogleService-Info.plist` files by path.
- [x] Local Firebase client config files are ignored by Git and remain untracked; EAS remote builds must provide file-type environment variables named `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`.
- [x] Mobile package and bundle identifiers are configured through environment values; development examples use `com.anirudhgeu.ownerdirectrental`.
- [x] Expo SDK 55 is installed and was physically validated on Android after Phase 2. The app keeps the documented Android 10/API 29+ product floor; current iOS support and store rules remain a pre-submission revalidation item.
- [x] Mobile phone OTP is behind a `PhoneOtpProvider` abstraction with native Firebase Auth for Android/iOS development builds.
- [x] Development fictional test-number flow is explicitly gated by non-production environment variables and uses development auth only when enabled.
- [x] API Firebase Admin token verification is wired through the existing provider boundary without service-account files in the repository.
- [x] API session, `/me`, preferences, role switching, age declaration, consent record, OTP start, and account-deletion baseline routes are implemented under `/api/v1`.
- [x] User, consent, data-request, OTP-attempt, and OTP-lock persistence is implemented with Mongo/Mongoose runtime repositories and in-memory test repositories.
- [x] Self-selected roles are limited to seeker, owner, and PG manager; moderator/administrator roles remain non-self-selectable.
- [x] OTP abuse controls cover hashed phone, device, and IP counters plus resend cooldown and lockout behavior.
- [x] Phase 2 tests cover sessions, protected auth, role validation, age declaration, consent records, deletion idempotency, and OTP rate limiting.
- [x] Firebase Console setup confirmed complete on 2026-09-11: Phone provider enabled, fictional test number configured, and SMS region policy allows India and the United States.

Out of Phase 2 and still intentionally not implemented at that milestone: Aadhaar, identity documents, ownership/property-control documents, property listings, payments, verification badges, document review queues, and later marketplace workflows.

## Phase 3A implementation status

Phase 3A is a private engineering foundation only. It is not a public release, not full Phase 3 completion, and does not make listings searchable or publishable.

- [x] Shared listing contracts define the six approved categories, integer-rupee money values, Indian address/location draft fields, public/owner/admin DTO boundaries, optimistic version fields, idempotency-key schema support, and the full Phase 3 listing state vocabulary.
- [x] Backend-enforced category-specific required-field matrices exist for all six approved categories and return structured missing-field keys for English/Hindi UI mapping.
- [x] Draft creation and autosave are implemented under `/api/v1/listings` with owner/PG-manager authorization, age declaration, object ownership checks, strict request schemas, atomic expected-version persistence updates, and private owner DTOs.
- [x] Phase 3A exposes only private draft behavior. Attempts to transition drafts to `live` or other review/publication states return `STATE_CONFLICT`.
- [x] Runtime Mongoose models and indexes exist for properties, units, publisher declarations, automated check runs, review decisions, and listing audit events, with enum validators on listing category/status, publisher role, visibility, unit status, automated-check fields, review fields, and audit fields. API tests still use in-memory repositories and do not require MongoDB.
- [x] Exact/private address fields are limited to owner/internal draft DTOs and are excluded from public DTO boundaries. Phase 3A does not expose a runtime public listing mapper or manufacture phone-verification trust state.
- [x] Tests cover all category matrices, missing required fields, owner/PG-manager draft creation, seeker/unauthenticated rejection, cross-owner denial, autosave, stale-version conflicts including two same-version updates racing, invalid state transitions, mass assignment, DTO privacy, absence of fake automated-check scores, Mongoose model caching/normalization, Mongoose enum validators, and the absence of mandatory document fields in listing contracts/routes.

Explicitly not implemented in Phase 3A: Cloudinary integration, image/video upload, document verification or upload, public search/map, listing publication, fake automated-check results, fake moderation decisions, payments, chat/contact/visits, and public listing pages.

## Phase 3B implementation status

Phase 3B is private media infrastructure only. It does not complete Phase 3, publish listings, expose public search/detail/media endpoints, or implement automated risk/moderation checks.

- [x] Shared media contracts define signed listing-photo upload requests/responses, upload completion, owner/public/admin media DTO boundaries, reorder requests, deletion request validation, approved raster MIME types/formats, guided photo labels, integer byte limits, positive dimensions, bounded filenames, and secret/private-metadata exclusion.
- [x] The API exposes private draft-only listing media endpoints under `/api/v1/listings/:id/media`: signed upload, completion, list, reorder, and idempotent delete.
- [x] Listing media operations require authentication, `listing:manage`, active owner/PG-manager role, age declaration, server-side listing ownership, and draft state. Cross-owner access returns 404.
- [x] Signed uploads are short-lived, server-scoped to configured Cloudinary folders/public IDs, and never expose `CLOUDINARY_API_SECRET`.
- [x] Cloudinary integration is behind the replaceable media-provider interface. Runtime supports a Cloudinary provider when configured and a deterministic fake provider for tests/local incomplete configuration. Staging and production reject incomplete Cloudinary configuration.
- [x] Upload completion verifies the signed upload parameters, verifies the Cloudinary response signature, inspects provider resource metadata before persistence, rejects unsupported/oversized/malformed/mismatched assets, enforces `resource_type=image`, and prevents duplicate provider assets. Concurrent duplicate completion is idempotent only for the same owner/listing asset.
- [x] `mediaAssets` persistence tracks listing/owner/provider identity, public ID/provider asset ID, resource type, format, MIME type, bytes, dimensions, guided label, internal quota slot, sort/order version, status, optimistic version, timestamps, and deletion state with Mongoose indexes and in-memory tests. MongoDB guard state enforces the configured active-photo maximum atomically.
- [x] Delete media requests use durable idempotency records with request fingerprints, short in-progress leases, retryable transient-failure state, and stored success results; create/delete/reorder mutate media order versions consistently.
- [x] Delivery DTOs return transformed thumbnail/display URLs with automatic quality/format delivery. Public transformed Cloudinary deliveries strip metadata when transformations are applied by default; this PR does not claim original upload metadata is stripped at rest.
- [x] Tests cover owner/PG-manager authorization, seeker/unauthenticated rejection, cross-owner 404, non-draft rejection, expired/invalid signatures, folder/public-ID forgery, unsupported MIME/format and video/PDF/SVG rejection, oversized/invalid-dimension/mismatched assets, max-photo limit, duplicate completion retry, stale reorder, provider delete retry behavior, DTO secrecy, model caching/indexes/enums, no Cloudinary network calls, and absence of document-upload fields/routes. Mongo-backed regression tests cover concurrent quota enforcement, duplicate completion races, sort-order compaction after deletion, stale reorder after create/delete, delete idempotency replay/conflict behavior, transient provider retry with the same key, expired in-progress lease reclamation, concurrent same-key delete behavior, and deletion finalization failure/retry consistency.

Explicitly not implemented in Phase 3B: mobile listing wizard, public listing/search/map/detail/media endpoints, listing publication, automated approval or risk scores, manual moderation UI, video, identity/ownership/Aadhaar/registry/bill/tax/lease/authorization documents, payments, chat, contact, and visits.

## Phase 3C implementation status

Phase 3C is the private listing submission and deterministic automated-check foundation. It does not expose public search/detail routes or an admin moderation queue.

- [x] Shared contracts define versioned publisher declaration acceptance, listing submission result DTOs, deterministic automated-check decisions, and safe owner-facing reason codes.
- [x] The API exposes `POST /api/v1/listings/:id/submit` for authenticated owner/PG-manager users with active publisher role, age declaration, phone-verified session, listing ownership, draft state, optimistic listing version, current declaration acceptance, terms acceptance, and `Idempotency-Key`.
- [x] Submission derives user ID, phone verification, active role, publisher role, listing ownership, declaration timestamps, declaration text hash, terms/declaration versions, and hashed IP/device metadata server-side. The request body cannot supply trust status, ownership, phone verification, actor IDs, or state transitions.
- [x] Draft submission enforces backend required-field matrices, zero-brokerage claim, current declaration acceptance, and required ready guided photos before publication. Validation failures remain in `draft` and return stable reason codes.
- [x] The deterministic built-in automated-check provider covers required-field completeness, required guided-photo coverage, exact normalized duplicate signals, repeated submission signals, brokerage/prohibited/fraud text patterns, prohibited document/evidence wording, contact information in listing text, implausible numeric values, category/detail inconsistencies, and basic ready-photo metadata. It stores structured reason codes and evidence, and it does not fabricate AI, OCR, computer-vision, moderation, risk-score, or third-party-provider results.
- [x] Low-risk submissions move through audited `draft -> automated_check -> live`; suspicious deterministic results move through `draft -> automated_check -> manual_review`; correction-required submissions stay `draft`.
- [x] Mongo persistence now includes publisher declarations, automated check runs, listing submission idempotency records, rolling repeated-attempt ledgers, listing audit events, and HMAC listing fingerprint guards with intentional indexes. Submission writes are transactionally consistent and idempotent; Mongo replica-set tests cover concurrency, retryable validation semantics, media/publication coordination, duplicate fingerprint races, and rollback.
- [x] Owner-facing submission responses include listing ID, resulting status/version, manual-review flag, safe reason codes/messages, check-run reference, and timestamps. They exclude fingerprints, internal evidence, private address data, hashed IP/device values, and moderation-only fields.
- [x] Tests cover live publication, manual-review routing, incomplete draft rejection, missing photos, missing/outdated declaration, unauthenticated/seeker/cross-owner rejection, stale versions, invalid states, idempotency replay/conflict, parallel same-key and different-key submissions, distinct units at the same property, transaction consistency, rollback, DTO secrecy, and absence of document-upload routes/fields.

Explicitly not implemented in Phase 3C: admin moderation UI or review decisions, public search/map/detail/media routes, mobile listing wizard, Google Maps integration, payments, chat, visits, subscriptions, analytics, notifications, document verification/property-proof uploads, fake AI/OCR/computer vision/moderation scores, and live-provider secrets.

## Phase 3D implementation status

Phase 3D adds the production-quality mobile owner/PG-manager listing creation wizard on top of the existing Phase 3A-3C private APIs. It does not add backend trust shortcuts, document verification, admin moderation, public discovery, chat, maps, payments, notifications, or later owner operations.

- [x] Mobile account settings now expose a `Post property` entry point only when the active role is `owner` or `pg_manager`; seekers remain outside the listing workflow and backend authorization remains authoritative.
- [x] Expo Router mobile wizard steps cover listing type, private location/public label, rent and costs, category-specific property details, amenities and supported policies, guided photos, review, declaration, and submit.
- [x] Mobile listing network code is separated into typed service functions for private draft create/read/list/update, requirements, signed photo upload, upload completion, media list/reorder/delete, and submission. Existing authenticated token flow and API envelopes are reused.
- [x] Draft creation uses the Phase 3A endpoint, stores only a non-sensitive local draft reference, and resumes known local/server drafts by re-fetching the authoritative server draft. Exact private addresses, tokens, provider signatures, and full draft payloads are not persisted in local resume state.
- [x] Autosave is centralized in a testable controller with debounce, one in-flight save per listing, coalesced edits, server-version advancement only after successful responses, retry state for failed saves, and conflict state on `VERSION_CONFLICT` without silent overwrite.
- [x] Photo selection uses the Expo-supported image picker. The client validates supported raster MIME type, size, and dimensions when available, requests a backend signed upload, uploads directly to the provider URL, completes through the backend, and re-fetches authoritative media state after upload, reorder, and delete mutations.
- [x] Guided photo progress covers `cover`, `room`, `bathroom`, `exterior`, and either `kitchen` or `common_area`. The UI exposes retry paths via repeated selection and supports reorder/delete with media order-version conflict handling.
- [x] Review uses the current declaration version/text from shared contracts, requires explicit declaration and terms acceptance, submits with listing version and a stable per-attempt idempotency key, prevents duplicate in-flight submits, and handles live, manual-review, validation, version, state, idempotency, auth, and authorization responses safely.
- [x] Owner-facing review and submission-success messaging deliberately avoids private exact address, internal moderation evidence, fingerprints, raw audit data, secrets, and admin-only data.
- [x] Mobile tests cover owner/PG-manager access and seeker rejection, draft ID/version retention, category-specific fields, debounced/coalesced autosave, successful version advancement, version conflict, retry state, required fields, guided-photo progress, signed upload/completion, upload validation/retry, media reorder conflict surfacing, double-submit prevention, live/manual-review/draft result handling, private-address privacy, and absence of document/property-proof upload labels.

Dependency/configuration changes: `apps/mobile` now depends on `expo-image-picker` for Expo-compatible photo selection. No new `EXPO_PUBLIC_*` secrets or provider credentials were added; existing `EXPO_PUBLIC_API_BASE_URL`, Firebase config, Cloudinary server config, declaration version/text, and listing fingerprint pepper requirements still apply.

Explicitly not implemented in Phase 3D: admin moderation queue/review decisions, public listing/search/map/detail/media endpoints, Google Maps/geocoding in the wizard, owner dashboard operations such as pause/renew/mark-rented/republish, material-edit review rules, payments, chat, visits, analytics, notifications, document verification/property-proof uploads, AI/OCR/computer-vision moderation, and live-provider secret configuration.

## Phase 3E implementation status

Phase 3E adds the private admin listing review queue and moderation decision workflow for listings routed to `manual_review` by Phase 3C deterministic automated checks. It does not add public discovery/search, owner operations, material-edit review rules, reports/appeals, broader trust-and-fraud tooling, or production provider deployment.

- [x] Shared contracts define review queue items, review detail DTOs, automated-check risk summaries, publisher declaration summaries, guided-photo summaries, standardized decision and reason-code schemas, cursor filters, and decision responses.
- [x] Protected admin endpoints exist under `/api/v1/admin/listing-reviews` for queue, detail, and decision submission. They use the existing response envelope, correlation IDs, centralized validation/errors, rate limits, authentication, and RBAC.
- [x] Moderator and administrator roles have `moderation:read` and `moderation:decide`. Seekers, owners, PG managers, unauthenticated callers, and wrong-role callers are rejected server-side.
- [x] The active queue returns only listings currently in `manual_review` and supports cursor pagination plus status, category, automated reason-code, and oldest/newest filters. Reason-code filtering is based only on the listing's authoritative `latestAutomatedCheckRunId`, is applied with a bounded Mongo aggregation rather than an unbounded application-memory ID set, and malformed cursors return `400 VALIDATION_FAILED`.
- [x] Review detail exposes listing fields, publisher role/phone-verification/declaration summary, guided-photo metadata and display URLs, safe automated-check reason codes/messages, listing state/version, and prior decision history. It excludes raw fingerprints, automated-check evidence blobs, IP/device hashes, provider credentials/asset identifiers, staff actor IDs, owner IDs, masked phone numbers, tokens, and secrets.
- [x] Decision submission supports `approve`, `request_changes`, and `reject` only. Valid decisions transition `manual_review -> live`, `manual_review -> changes_required`, or `manual_review -> rejected` respectively. Approval requires `meets_policy`; non-approval decisions require a non-approval reason code and may include a bounded moderator note.
- [x] Decisions require `Idempotency-Key`, optimistic expected listing version, and valid `manual_review` source state. Same-key identical retries, including temporary in-progress duplicate-key races, safely converge on the stored result when available; if an identical request is still in progress after the bounded wait, the API returns retryable `REQUEST_IN_PROGRESS`. Conflicting key reuse returns `IDEMPOTENCY_CONFLICT`, stale versions return `VERSION_CONFLICT`, and invalid source states return `STATE_CONFLICT`.
- [x] Mongo decision persistence is transactional: listing state/version, immutable `reviewDecisions`, listing audit event, and decision idempotency result are committed together, with retry handling for retryable Mongo errors and rollback coverage for injected finalization faults.
- [x] Mongoose indexes were extended for active review queue pagination/filtering, latest-check reason filtering, review decision lookup, and decision idempotency. No parallel storage system or document/property-proof upload flow was introduced.
- [x] Admin web now provides a functional staff token sign-in flow, paginated review queue, filters, loading/empty/error/retry states, detail screen with photos/risk/declaration context, accessible decision controls, confirmation before commit, synchronous double-submit prevention, conflict handling, authentication-expiry session clearing, and success navigation. It keeps the staff bearer token in `sessionStorage` only and persists only a non-secret per-browser installation UUID in `localStorage`.
- [x] Tests cover moderator/admin access, wrong-role rejection, active queue filtering and pagination, malformed cursor rejection, latest-check reason filtering, DTO privacy, review detail, valid approval/request-changes/rejection transitions, invalid reason, stale version, invalid source state, concurrent decisions, same-key idempotent replay/convergence, conflicting idempotency reuse, audit creation, Mongo atomic persistence, transaction rollback, and admin session/helper behavior.

Explicitly not implemented in Phase 3E: owner listing operations such as pause/renew/mark-rented/republish, material-edit review rules, public discovery/search/detail/map/media integration, reports/appeals, broad trust-and-fraud operations, staff MFA enrollment/re-authentication UX, live production deployment/provider configuration, property-proof or identity-document upload, Aadhaar, registry, lease, bill, tax, or authorization-document workflows.

## Phase 3F implementation status

Phase 3F adds safe owner/PG-manager edits for existing live listings. It does not add public discovery/search/detail routes, owner dashboard operations such as pause/renew/mark-rented/republish, reports/appeals, chat, maps, payments, notifications, or any document/property-proof workflow.

- [x] Backend edit classification is centralized in `apps/api/src/listings/editClassification.ts`. Harmless availability edits are `details.availabilityDate`, `details.availableBeds`, `details.bedAvailable`, `details.roomAvailable`, `details.unitAvailable`, and unit availability/status fields. Material edits are category, title/description, public/private location, costs, amenities, non-availability details, policies, unit non-availability fields, and zero-brokerage changes that still preserve `true`. Prohibited/unsupported edits include changing `zeroBrokerageClaimed` away from `true`, actor/trust/provider/audit fields, ownership or identity document fields, and live guided-photo/media mutations.
- [x] Live material edits do not overwrite the approved live representation before checks/review. The current approved `draft` remains the live representation; one embedded `pendingRevision` stores the proposed category/draft, base version, revision version, bounded redacted changed-field summary, automated-check linkage, review status, timestamps, safe messages/reason codes, and internal fingerprint rollback data when a pending revision temporarily replaces the duplicate guard.
- [x] Owner/PG-manager endpoints now include `GET /listings/:id/edit-state`, `POST /listings/:id/edit`, `GET /listings/:id/revisions/pending`, and `POST /listings/:id/revisions/pending/cancel`. They reuse authentication, active publisher role checks, age declaration where mutating, ownership checks, strict Zod schemas, centralized error envelopes, correlation IDs, optimistic expected listing versions, and edit-submission idempotency.
- [x] State behavior is constrained to documented transitions: harmless live edits remain `live`; low-risk material edits run automated checks and may atomically replace the live representation; suspicious material edits keep the listing `live` with `pendingRevision.status=manual_review`; correction-required material edits keep the listing `live` with `pendingRevision.status=changes_required`; admin approval applies the pending revision atomically; request-changes/rejection preserves the previous live representation.
- [x] Phase 3C deterministic checks are reused for material revisions with `trigger=edit`. Material edits build the proposed revision fingerprint with `LISTING_FINGERPRINT_PEPPER`, exclude the listing's own guard from exact-duplicate matches, record edit attempts in the same rolling 60-minute ledger as submissions, and pass real duplicate/repeated-attempt signals to the check provider inside the transaction. Phase 3E admin review routes distinguish `initial_submission` from `material_edit`, show the proposed revision to reviewers, include a bounded redacted before/after field summary, and prevent stale decisions through the listing expected version and active pending revision identity.
- [x] Phase 3B media mutations remain draft-only. Guided-photo/media changes are classified as material but unsupported on live listings in Phase 3F; edit submission can include an expected media order version and rejects stale media snapshots.
- [x] Mongo persistence extends the existing `properties`, `automatedCheckRuns`, `reviewDecisions`, `listingAuditEvents`, duplicate-guard/attempt-ledger, and idempotency collections. New indexes cover pending revision effective review lookup, pending revision identity, edit idempotency, and edit automated-check lookup. Review queue pagination uses the effective review timestamp (`pendingRevision.submittedAt` for material revisions, listing `submittedAt` for initial submissions) with deterministic `_id` tie-breaking. Audit `safeMetadata` stores only field paths/classifications and bounded IDs/results, not raw contact details, exact/private address values, precise coordinates, fingerprints, provider IDs, tokens, or unrestricted user text. No parallel listing store was introduced.
- [x] Mobile adds typed client calls for editable state, edit submission, and pending revision lookup, plus a minimal account-screen owner status summary for pending-review/changes-required/rejected material edits. It does not implement the full Phase 5 owner dashboard.
- [x] Tests cover owner/PG-manager access, wrong-role and cross-owner rejection, harmless live updates, material classifications, prohibited zero-brokerage/document-field rejection, stale listing/media versions, same-key idempotent replay, conflicting idempotency reuse, live media mutation rejection, duplicate/repeated-attempt material-edit checks, rolling 60-minute attempt boundaries, transaction rollback, pending material review DTO/audit privacy, effective review queue ordering/cursors/category/reason filters, admin approval applying a revision, and request-changes preserving the existing live representation.

Explicitly not implemented in Phase 3F: editing live guided photos, full owner dashboard/list management, pause, renew, mark-rented, republish, public listing/search/map/detail/media routes, reports, appeals, chat, payments, notifications, Google Maps integration, ownership/property-control/identity/Aadhaar/registry/lease/bill/tax/authorization-document uploads, production admin MFA/session hardening, and production deployment/provider configuration.

## Phase 4 implementation status

Phase 4 adds public discovery/search/map/detail plus seeker favorites and saved searches. It does not add chat, visits, payments, alerts, reports, owner dashboard operations, production deployment, or any document/property-proof workflow.

- [x] Public listing projection is a dedicated allow-listed mapper for authoritative `live` listings only. It exposes listing ID, category, title/description with contact-text redaction, public location label, city/locality/state, approximate coordinates, public costs, amenities, details, safe policies, availability fields, ready media URLs, publisher type, zero-brokerage label, live timestamp, and updated timestamp.
- [x] Public DTOs never include exact/private address lines, postal code, precise coordinates beyond the stored approximate point, owner IDs, actor IDs, phone/contact details, fingerprints, duplicate signals, provider asset/public IDs, session/auth data, audit events, moderation notes, pending revisions, trust/fraud internals, or unpublished drafts.
- [x] Public APIs are implemented under `/api/v1`: `GET /listings/discover`, `GET /listings/search`, `GET /listings/:id/public`, `GET /listings/:id/public/media`, and `GET /listings/map`.
- [x] Search supports strict Zod validation, bounded page sizes, opaque cursor pagination, deterministic newest/oldest/relevance ordering, text search without user regexes, safe malformed cursor/filter errors, and database-side Mongo predicates/indexes for city, locality, state, category, rent bounds, amenities, furnishing, tenant preference, availability date, BHK, bed/room/unit availability, publisher type, zero-brokerage, and query text.
- [x] Map discovery uses only `location.approximatePoint`, supports bounding boxes including antimeridian-spanning boxes, bounded nearby radius queries up to 25 km, longitude/latitude validation, and bounded result counts. No paid geocoder or external maps provider is called in Phase 4.
- [x] Public listing detail/media return ordered `ready` media only, guided labels, cover photo selection, safe availability, zero-brokerage label, publisher type, and related public metadata. Non-live listings return 404 from discovery, search, map, detail, and media.
- [x] Authenticated seeker favorites are implemented at `POST /me/favorites/:listingId`, `DELETE /me/favorites/:listingId`, and `GET /me/favorites` with idempotent add/remove behavior, unique user/listing persistence, bounded cursor pagination, cross-user isolation, and hidden favorite rows when a saved listing is no longer live.
- [x] Authenticated seeker saved searches are implemented at `POST /me/saved-searches`, `GET /me/saved-searches`, `PATCH /me/saved-searches/:id`, and `DELETE /me/saved-searches/:id` with strict reusable filter schema, user ownership, a database-enforced 25-search per-user limit, normalized persisted filters, optimistic versioning, idempotent deletion that frees capacity, and timestamps. Notification delivery is intentionally deferred.
- [x] Mongo persistence adds public discovery/search indexes on `properties`, plus `favorites` and `savedSearches` collections with uniqueness, ordering, ownership, and saved-search quota-slot indexes. Mongo replica-set tests cover public live querying, approximate map querying, favorite uniqueness, concurrent saved-search limit enforcement, saved-search optimistic updates, and required indexes.
- [x] Mobile adds Explore, list/map discovery view, filters, search, paginated result cards, pull-to-refresh, loading/empty/error states, listing detail with photo gallery and safe location, favorite/unfavorite, Favorites, and Saved searches screens with English/Hindi strings and accessible touch targets. No native map package was added; the map view remains a provider-free approximate coordinate list so non-map discovery works without Google Maps configuration.
- [x] Tests cover live-only visibility, draft/manual-review exclusion, exact-address/owner privacy, public DTO allowlisting, supported filter combinations, explicit newest/oldest/relevance search ordering, cursor sort mismatch rejection, text search, malformed cursor rejection, bounding-box/nearby map queries, favorite replay/hidden-listing behavior, saved-search ownership/version/limit/deletion behavior, and Mongo parity for critical persistence/index behavior.

Deferred from Phase 4: saved-search push/email/SMS alerts, clustered native map rendering, related/similar listings, recent-view history, contact/chat/visits, reports/appeals, analytics/recommendation ML, production Google Maps/EAS map configuration, owner dashboard operations, and deployment.

## Phase 5 implementation status

Phase 5 adds owner/PG-manager operations and inventory freshness controls on top of the existing live listing lifecycle. It does not add seeker contact requests, chat, visits, notifications, reports/appeals, payments, production deployment, or any document/property-proof workflow.

- [x] Shared contracts define owner dashboard summaries, owner listing operations, inventory unit DTOs, version-checked unit create/update requests, freshness metadata, and public availability freshness fields.
- [x] Owner/PG-manager APIs now include `GET /listings/owner-dashboard`, `POST /listings/:id/pause`, `POST /listings/:id/renew`, `POST /listings/:id/mark-rented`, `POST /listings/:id/republish`, and unit inventory routes under `/listings/:id/units`.
- [x] Owner operations require authentication, active owner/PG-manager role, age declaration for mutations, listing ownership, supported source states, and optimistic listing versions. `pause` removes live listings from public discovery, `mark-rented` moves listings to `occupied`, and `renew`/`republish` return listings to `live` while recording freshness confirmation dates.
- [x] PG/shared inventory units support room type, occupancy, total/available beds, rent override, availability date, gender policy, status, ownership scoping, and optimistic unit versions.
- [x] Freshness suppression is available as a worker-facing repository job that expires live listings whose confirmation due date has passed, with audit events and without exposing exact address or internal moderation data publicly.
- [x] Public listing DTOs include `availabilityLastConfirmedAt` and a bounded freshness status derived from listing freshness only. Public discovery remains live-only and continues to exclude exact/private address, owner IDs, provider IDs, fingerprints, and pending revisions.
- [x] Mobile adds an owner dashboard entry from account settings, status/count cards, a leads metrics shell, version-checked pause/renew/mark-rented/republish actions, and basic PG/shared bed availability updates.
- [x] Tests cover owner operation version conflicts, supported transitions, cross-owner inventory rejection, unit optimistic updates, stale suppression, shared contract privacy/version validation, and mobile API endpoint wiring.

Explicitly not implemented in Phase 5: seeker-to-owner contact requests, chat, visits, push/in-app notifications, saved-search alert delivery, response-rate calculation from real messages/visits, ranking changes from owner metrics, reports/appeals, support workflows, Google Maps provider integration, ownership/property-control/identity/Aadhaar/registry/lease/bill/tax/authorization-document uploads, and production admin MFA/session hardening.

## Phase 6 implementation status

Phase 6 adds REST-first seeker-to-owner interactions, listing-tied chat records, visit requests, blocks, notification records, and real owner lead metrics. It does not add production push delivery, Socket.IO fanout, reports/appeals, payments, exact-address disclosure UI, or document/property-proof workflows.

- [x] Shared contracts define contact request, conversation, message, quick-question, block, visit, notification, and owner lead summary DTOs and request schemas.
- [x] Contact requests require authenticated seeker role, age declaration, live listing visibility, non-owner interaction, and no block between seeker and publisher. Duplicate active requests are rejected. Owner/PG-manager accept/decline decisions are role- and owner-scoped.
- [x] Accepted contact requests can create a listing-tied conversation. Phone and exact-address sharing are stored only as bounded approval flags; exact addresses and phone values are not returned in Phase 6 DTOs.
- [x] Conversations and messages support REST list/detail/send/read/end flows, localized quick-question keys, delivered/read metadata, participant checks, blocked-state enforcement, and deterministic advance-payment demand flags.
- [x] Visit requests require authenticated seeker role, age declaration, live listing visibility, non-owner interaction, visitor counts, valid date windows, and no block. Owner/PG-manager accept/propose decisions and participant cancel/complete/outcome flows are implemented with required `Idempotency-Key` headers on visit decisions.
- [x] Blocks are idempotent per blocker/blocked user pair and immediately prevent new contact requests or active message sends between the pair.
- [x] Mongo persistence adds `contactRequests`, `conversations`, `messages`, `blocks`, `visitRequests`, and `notifications` schemas with indexes matching the Phase 6 access patterns. API tests use in-memory repositories; runtime server uses Mongo repositories.
- [x] Owner dashboard metrics now count real contact and visit records and include per-listing lead summaries with unread message counts.
- [x] Mobile adds property-detail contact/chat/visit actions, conversation list, chat detail with quick questions, visit request form, and owner lead summaries with English/Hindi strings and safety-warning surfaces.
- [x] Public listing detail DTOs include the configured safety warning text. The warning remains environment-configurable via `SAFETY_WARNING_TEXT`.

Explicitly not implemented in Phase 6: production push provider delivery/retry workers, Socket.IO real-time fanout, saved-search alert delivery, notification settings UX, native notification permission prompts, exact-address/phone reveal UI values, owner visit decision mobile screens beyond lead/chat entry points, reports/appeals/support queues, ranking changes from response metrics, payments, document verification/property-proof uploads, and production deployment/provider configuration.

## Required future credentials and configuration

Least-privilege Firebase Admin service identity supplied through secret environment variables; EAS file-type environment variables `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`; approved public brand/package IDs/URLs; MongoDB Atlas URI; support, grievance, legal, and emergency contacts; legal-approved `LISTING_DECLARATION_VERSION`/`LISTING_DECLARATION_TEXT`; and `LISTING_FINGERPRINT_PEPPER` before production. Cloudinary media use requires `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER`, `CLOUDINARY_SIGNATURE_TTL_SECONDS`, `MEDIA_MAX_BYTES`, and `MEDIA_MAX_PHOTOS_PER_LISTING`; staging and production reject incomplete Cloudinary and listing-fingerprint pepper configuration. The Phase 3D mobile wizard and Phase 4 discovery screens require the existing public API base URL and native Firebase app config for authenticated device builds. Phase 4 does not require a mobile map SDK because the first map/list view is provider-free; a future native map package will require Google Maps keys and EAS/native configuration. Later provider phases still require Google Maps, Firebase Analytics, Sentry, and deployment secret-store configuration. No credentials are present in the repository.
