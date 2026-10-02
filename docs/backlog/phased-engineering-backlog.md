# Phased Engineering Backlog

Owner-Direct Rental Marketplace

This backlog follows dependency order. Milestones are private engineering phases, not public incomplete releases. Public release occurs only after the complete in-scope product passes release gates.

## Phase 0 Product Decisions and Legal Inputs

Dependencies: none.

Deliverables:

- Record confirmed decisions in `docs/DECISIONS.md`.
- Keep "OwnerDirect" as temporary internal codename only and define configurable branding/package/URL/email strategy.
- Plan final brand shortlist and legal clearance workflow as a pre-launch action.
- Configure exact first Dehradun micro-markets: Clement Town/Graphic Era, Prem Nagar/Nanda Ki Chowki/UPES, Sudhowala/Chakrata Road, Mussoorie Diversion Road/DIT, and Ballupur/Kaulagarh.
- Complete interview-driven field validation with at least 20 seekers and 15 owners/PG managers.
- Use confirmed initial providers: Firebase Authentication phone OTP, Google Maps Platform, Cloudinary, Firebase Analytics, and Sentry.
- Draft privacy notice, terms, listing standards, trust/self-declaration explanation, safety center, deletion page, owner onboarding/wait-list notices, and grievance/support policy.
- Record the deliberate product decision to reduce publisher friction and improve property supply by replacing mandatory document verification with phone-verified self-declaration.
- Define provisional retention schedule and data inventory; legal review remains required before production.
- Plan individual developer-account assumption and later organization migration path.

Exit criteria:

- Required decisions are documented.
- Category-level mandatory fields are final.
- Pre-launch actions are tracked: final brand clearance, legal retention review, backup moderator appointment, Expo/store requirement recheck, configured support contacts, and developer-account finalization.

## Phase 1 Foundation

Dependencies: Phase 0 decisions sufficient for scaffolding.

Deliverables:

- Create monorepo, package manager, TypeScript configs, linting, formatting, test infrastructure.
- Add apps: mobile, admin, public web, API, workers.
- Add shared packages: API contracts, domain, i18n, test utilities, config.
- Add provider interfaces for OTP, maps, media, analytics, and crash reporting.
- Add configurable required-field matrix support in shared domain/contracts.
- Configure dev/staging/prod environment separation and `.env.example`.
- Implement CI quality gates.
- Implement shared error envelope, error codes, DTO strategy, validation pattern, RBAC primitives, audit helper, and idempotency helper.
- Create MongoDB connection, base models, migrations/index bootstrap, and seed locations.
- Implement structured logging, correlation IDs, Sentry setup, and health checks.
- Add provider budget configuration with INR 5,000/month initial production target and 50/75/90/100% alert thresholds.

Exit criteria:

- CI passes lint/typecheck/unit smoke tests.
- Local API, mobile shell, admin shell, and public web shell run against non-production services.
- No feature mocks are present in production configuration.

## Phase 2 Auth, Profiles, Roles, and Compliance Baseline

Dependencies: Phase 1.

Deliverables:

- Phone OTP session flow through provider abstraction with Firebase Authentication as initial provider and abuse controls.
- Server-side token verification.
- User profiles, role switching, age declaration, consent records.
- Mobile onboarding screens: splash, language, permissions, city, login, OTP, role, age declaration.
- Admin login/MFA, session expiry, sensitive-action re-authentication, audit logging, and optional IP allowlist configuration.
- In-app privacy/account settings baseline.
- Public compliance pages shell, deletion request form, owner onboarding form, and wait-list form with consent, privacy disclosure, rate limits, and backend submission.

Exit criteria:

- Guest browse path and protected-action sign-in gates work.
- Role and object permission tests pass.
- OTP rate-limit and lockout tests pass.

## Phase 3 Listings, Media, and Moderation Core

Dependencies: Phase 2.

Deliverables:

- Property, unit, media, publisher declaration, automated check, review decision, audit models and indexes.
- Owner listing wizard with category, publisher role, location, details, costs, amenities, guided photos, preview/declaration/submit; target approximately five minutes with autosave and drafts.
- Backend-enforced configurable required-field matrices for every property category.
- Signed Cloudinary media upload pipeline, metadata stripping, image compression, file validation, transformations, and replaceable media interface.
- Phone-verified self-declaration capture and backend enforcement before publication.
- Automated duplicate, spam, prohibited-content, photograph, and risk checks.
- Admin listing review queue and decision workflow for suspicious/high-risk listings.
- Property state machine and material edit review rules: `draft -> automated_check -> live`, manual-review branches, reported/hidden/suspended/occupied/expired terminal or operational states.
- Owner listings screen, review status, pause, renew, mark rented, republish.

Exit criteria:

- Owner/PG manager can create a draft, accept the declaration, pass automated checks, and have a low-risk listing become searchable without manual staff review.
- Suspicious listings enter manual review and can be approved, changed, or rejected.
- No first-release route, screen, storage purpose, or admin queue accepts mandatory ownership, identity, property-control, Aadhaar, lease, registry, bill, tax, or authorization documents.
- Material edit and harmless availability update rules are tested.

Phase 3D status note: the mobile owner/PG-manager listing wizard now creates and resumes private drafts, autosaves with optimistic versions, uploads guided photos through the signed media pipeline, shows required-field/photo progress, captures declaration/terms acceptance, and submits through the Phase 3C endpoint.

Physical Android E2E follow-ups recorded after PR #11 stabilization: prevent continuing from Step 6 until required photo categories are complete, disable or replace the active Step 7 submit action after successful publication, and render public amenity labels from friendly localized display text instead of raw keys such as `power_backup` and `water_supply`.

Phase 3E status note: the admin review queue and decision workflow now lets authorized moderators/administrators review listings in `manual_review` and apply auditable, idempotent, optimistic-version checked `approve`, `request_changes`, and `reject` decisions. Queue reason filters use only the authoritative latest automated-check run through a bounded Mongo query, invalid cursors fail closed with validation errors, identical still-running decision retries return `REQUEST_IN_PROGRESS` instead of idempotency conflict, and the admin web keeps bearer tokens session-scoped while persisting only a non-secret browser installation UUID.

Phase 3F status note: safe live listing edits now preserve the approved live representation while material revisions pass deterministic checks and, when needed, admin review. Harmless availability edits remain live; low-risk material edits can replace live data only after checks pass; suspicious material edits create one pending revision; approval atomically applies that revision; request-changes/rejection preserves the existing live listing and restores its internal duplicate guard. Material edits reuse Phase 3C HMAC duplicate fingerprints and the rolling 60-minute attempt ledger, and the admin queue paginates mixed initial/material reviews by a single effective review timestamp. Guided-photo/media changes are classified as material but remain unsupported on live listings in Phase 3F. Remaining Phase 3+/later work still includes the full owner dashboard and operations, public discovery/search integration, reports/appeals, broader trust-and-fraud operations, hardened production admin MFA/session infrastructure, and production deployment/provider configuration.

## Phase 4 Discovery, Search, Map, Favorites, Saved Searches

Dependencies: Phase 3 approved listings.

Deliverables:

- Search endpoint with filters, sort, cursor pagination, geospatial queries, projections, and ranking.
- Google Maps Platform-backed location autocomplete, service areas, landmarks, colleges, directions, quotas, caching, and usage alerts behind provider interface.
- Mobile Explore, results, filters, sort, map, zero-results, details, gallery, cost, trust signals, owner profile.
- Favorites and saved searches with alert cadence.
- Offline recent-results and honest empty states.

Exit criteria:

- Search p95 target is met on staged expected-load data.
- List/map parity tests pass.
- Saved-search alerts operate on approved live listings only.

Phase 4 status note: public live-only discovery/search/detail/media/map APIs are implemented under `/api/v1/listings/*` with strict filters, bounded cursor pagination, relevance/newest/oldest ordering, no user-controlled regexes, approximate geospatial map queries, and schema-validated public-safe DTO projection. Authenticated seeker favorites and saved searches are implemented with uniqueness, hidden-favorite behavior for non-live listings, ownership checks, a database-enforced 25-search limit, and optimistic saved-search updates. Mobile now includes Explore, list/map view, filters, listing cards, detail/gallery, favorites, and saved-search management with English/Hindi strings. Saved-search alert delivery, native clustered maps, Google Maps autocomplete/service-area/directions provider work, recent offline results, owner profile depth, search load testing on staged inventory, and broader owner operations remain deferred.

## Phase 5 Owner Operations and Inventory

Dependencies: Phase 3, Phase 4.

Deliverables:

- Owner dashboard, leads shell, listing insights, unit/bed inventory management.
- Availability confirmation jobs, reminders, stale suppression/expiry.
- Response-rate and response-time metrics.
- PG inventory filters and availability display in search/detail.
- Optional displayed staff contact for a property, while keeping schema ready for future multi-staff accounts.

Exit criteria:

- PG inventory can be updated safely with version checks.
- Freshness jobs suppress stale listings.
- Owner metrics affect ranking inputs.

Phase 5 status note: owner/PG-manager dashboard operations and inventory freshness controls are now implemented. Authenticated publishers can view an owner dashboard, pause live listings, renew freshness, mark listings rented, republish paused/occupied/expired listings with fresh availability, and manage PG/shared inventory units with ownership and optimistic version checks. A worker-facing stale suppression job expires live listings whose availability confirmation is overdue, and public listing DTOs expose only bounded freshness metadata. The mobile app includes an owner dashboard entry, operational action buttons, lead metric placeholders, and basic bed availability updates. Remaining later work includes real contact/chat/visit leads, notification reminders, saved-search alert delivery, response-rate computation from actual interactions, ranking changes from owner metrics, reports/appeals, and broader trust/support/admin operations.

## Phase 6 Interaction, Chat, Contact, Visits, Notifications

Dependencies: Phase 4 searchable listings, Phase 5 lead concepts.

Deliverables:

- Contact requests and phone/exact-address release rules.
- Conversations/messages REST and Socket.IO contracts.
- Quick questions, unread/read/delivered, mute, retry, failure states.
- Visit request, accept/propose/decline/cancel/reschedule/complete/outcome.
- Push and in-app notification pipeline, templates, rate caps, retries.
- Blocks and report entry points from chat/listings/media/users.

Exit criteria:

- End-to-end seeker-to-owner contact, chat, visit, reminders, block/report flows pass.
- Socket authorization and blocked-user tests pass.
- Notification delivery and retry behavior are observable.

Phase 6 status note: REST-first contact requests, listing-tied conversations/messages, quick questions, visit requests/decisions/outcomes, blocks, notification records, and owner lead metrics are implemented. Mobile property detail now exposes contact/chat/visit entry points, chat screens, visit request form, and owner lead summaries. Safety warnings are surfaced from configuration. Remaining Phase 6+/later work includes production Socket.IO fanout, push/in-app notification delivery workers and permission UX, saved-search alert delivery, owner mobile visit-decision screens beyond lead entry points, block/report entry points from every surface, response-rate ranking inputs, and full reports/appeals/support operations.

## Phase 7 Trust, Fraud, Reports, Appeals, Support, Admin Operations

Dependencies: Phases 3 and 6.

Deliverables:

- Trust-signal explanations for self-declared owner/PG manager, phone verified, zero brokerage claimed, and availability last confirmed date.
- Safety warning surfaces on property detail, chat, and visit screens.
- Fraud flags: repeated broker reports, many unrelated properties/cities, duplicate addresses/photos/descriptions, brokerage/commission/service-fee language, phone numbers inside images, suspicious same-device accounts, advance-payment demands in chat, frequent deletion/reposting, price anomalies, and location mismatches.
- Reports queue, report detail, conversation context redaction, standardized listing decision reasons, and first-release report categories.
- Appeals queue and second-review workflow.
- User management with warnings, suspensions, bans, roles, audit history.
- Support tickets with assignment, notes, categories, SLA metrics.
- Location controls for all Indian states/cities/localities/colleges/landmarks, notification center, feature flags, audit log, analytics dashboards, public form submissions, required-field matrices, and provider budgets.

Exit criteria:

- Moderation SLAs are visible.
- Admin can handle listings, declarations, risk signals, users, reports, appeals, support, locations, templates, flags, data requests, and audit history.
- Minimum necessary access and audit tests pass.

## Phase 8 Privacy, Security, Operations, and Store Readiness

Dependencies: All core flows.

Deliverables:

- Account deletion end to end, public deletion request, export request, provisional retention jobs, backup deletion policy, and legal-hold support.
- Consent withdrawal and marketing consent separation.
- Security hardening: headers, CORS, payload caps, NoSQL sanitization, SSRF-safe URL handling, file signature checks, secret rotation.
- Admin MFA, least privilege, session expiry, sensitive-action re-authentication, audit logs, optional allowlist.
- Backup/restore automation and monthly restore runbook.
- Incident response, law-enforcement request, breach response, provider outage, queue retry, support rota.
- Store assets, reviewer account/review-mode OTP, privacy labels/Data safety, screenshots with real inventory, release notes, staged rollout, rollback.
- Confirm selected Expo SDK minimums against Android 10/API 29+ and iOS 15+ targets; document any higher Expo-supported minimum.

Exit criteria:

- Security review has zero critical/high issues.
- Account deletion and privacy disclosures match implemented SDK behavior.
- Backup restore and incident drill pass.

## Phase 9 Beta, Inventory Seeding, and Public Release Gate

Dependencies: Phase 8.

Deliverables:

- Internal and TestFlight testing.
- Google closed testing with required opted-in testers for required duration if the individual account path requires it.
- Android and iOS device matrix testing, including Hindi users and low-end Android.
- Seed and audit 300 to 500 live listings in launch region, with phone-verified publishers, accepted self-declarations, visible zero-brokerage claims, risk-check coverage, and less than 15% stale inventory.
- Daily moderation/support coverage scheduled.
- Second backup moderator appointed and configured before public beta.
- Release dashboards verified.

Exit criteria:

- Release gates in SRS are met.
- First active market thresholds are met.
- Product owner approves public release.
