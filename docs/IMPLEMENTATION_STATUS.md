# Implementation Status

Updated: 2026-09-16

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

- Admin authentication UX/API session integration and operational moderation remain limited to the protected shell; full staff MFA workflows are still a later operational hardening item before beta.
- Public onboarding, wait-list, support, grievance, and deletion submission APIs/forms are not implemented; pages explain their current availability without simulating submission.
- Legal text is deliberately brief and provisional pending professional review.
- Redis is available locally for future scale/queues but is not connected by Phase 1 runtime code.
- Workers, provider integrations, listing media upload, automated publication checks, public search, and public listing detail remain later backlog phases.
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

## Required future credentials and configuration

Least-privilege Firebase Admin service identity supplied through secret environment variables; EAS file-type environment variables `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`; approved public brand/package IDs/URLs; MongoDB Atlas URI; support, grievance, legal, and emergency contacts. Later provider phases require Google Maps, Cloudinary, Firebase Analytics, Sentry, and deployment secret-store configuration. No credentials are present in the repository.
