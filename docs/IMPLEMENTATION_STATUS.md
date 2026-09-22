# Implementation Status

Updated: 2026-09-21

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
- Workers, provider integrations beyond Cloudinary media, public search, and public listing detail remain later backlog phases.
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

## Required future credentials and configuration

Least-privilege Firebase Admin service identity supplied through secret environment variables; EAS file-type environment variables `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`; approved public brand/package IDs/URLs; MongoDB Atlas URI; support, grievance, legal, and emergency contacts; legal-approved `LISTING_DECLARATION_VERSION`/`LISTING_DECLARATION_TEXT`; and `LISTING_FINGERPRINT_PEPPER` before production. Cloudinary media use requires `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER`, `CLOUDINARY_SIGNATURE_TTL_SECONDS`, `MEDIA_MAX_BYTES`, and `MEDIA_MAX_PHOTOS_PER_LISTING`; staging and production reject incomplete Cloudinary and listing-fingerprint pepper configuration. The Phase 3D mobile wizard also requires the existing public API base URL and native Firebase app config for authenticated device builds. Later provider phases still require Google Maps, Firebase Analytics, Sentry, and deployment secret-store configuration. No credentials are present in the repository.
