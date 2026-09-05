# AGENTS.md

Owner-Direct Rental Marketplace

These standards apply to all coding agents and contributors working in this repository.

## 1. Product Boundary

- "OwnerDirect" is only a temporary internal project codename. Do not treat it as the final brand.
- App name, package identifiers, public URLs, email addresses, emergency contacts, support addresses, budget thresholds, and moderator identities must be configuration values and must not be hardcoded.
- Build a production-ready owner-direct rental marketplace for Android, iOS, admin web, public compliance pages, backend API, workers, and MongoDB.
- Do not implement broker listings, payments, rent/deposit escrow, property sales, lending, insurance, legal agreement execution, automated tenant background checks, or open roommate social networking in the first public release.
- First-release listing publication uses phone-verified self-declaration to reduce publisher friction and improve property supply.
- Do not build mandatory, hidden, or unused ownership-document, identity-document, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document upload functionality.
- Public release must include the complete approved scope. Private milestones are allowed; incomplete public releases are not.
- Production must not contain mock functionality, placeholder text, test listings, fake providers, or debug-only bypasses.

## 2. Technology Standards

- Mobile: React Native, Expo, TypeScript, Expo Router.
- Admin: React, Vite, TypeScript.
- Public web: React/Vite or static-rendered React with TypeScript.
- Backend: Node.js, Express, TypeScript.
- Database: MongoDB Atlas with Mongoose.
- Shared validation/contracts: Zod or approved equivalent in shared TypeScript packages.
- Realtime: Socket.IO with Redis adapter when scaled.
- Package manager: pnpm workspaces unless explicitly changed.
- Initial providers: Firebase Authentication phone OTP, Google Maps Platform, Cloudinary, Firebase Analytics, and Sentry.
- OTP, maps, media, analytics, and crash/error reporting must use provider interfaces so replacements do not require substantial client rewrites.
- Initial platform targets are Android 10/API 29+ and iOS 15+, unless the selected current stable Expo SDK requires a higher minimum. Document any higher Expo-supported minimum before implementation.
- Public release uses a polished accessible light theme. Full dark mode is not required, but system dark-mode settings must not make screens unreadable.

## 3. Coding Standards

- Keep business rules server-side or in shared pure domain packages; clients are not trusted.
- Use strict TypeScript. Avoid `any` unless justified with a comment and isolated at integration boundaries.
- Keep DTOs separate for public, owner, and admin responses.
- Use schema validation at every API boundary.
- Enforce listing required fields through configurable backend-required field matrices by property category. Do not hardcode the rules only in mobile UI.
- Before publishing, require OTP verification, selected publisher role, zero-brokerage claim, accepted declaration text/version, required-field validation, photograph validation, duplicate/spam checks, and prohibited-content checks.
- Use the listing state flow `draft -> automated_check -> live`, with branches to `pending_manual_review`, `changes_requested`, `rejected`, `reported`, `temporarily_hidden`, `suspended`, `occupied`, and `expired`.
- Use clear state machines for properties, visits, reports, appeals, and data requests.
- Do not hard-code UI strings. Add English and Hindi translation keys.
- Prefer small cohesive modules with tests near the behavior they cover.
- Avoid unrelated refactors in feature branches.
- Use cursor pagination for list endpoints.
- Use optimistic concurrency for listing and inventory edits.
- Add correlation IDs to logs and responses.

## 4. Security Standards

- Verify Firebase/OTP tokens server-side for every protected REST request and Socket.IO connection.
- Enforce RBAC and object-level ownership checks on the server for every protected action.
- Never trust client-calculated price totals, roles, ownership, exact-address access, or media IDs.
- Use strict CORS, secure headers, TLS, HSTS on web, request timeouts, payload caps, NoSQL query sanitization, and file signature validation.
- Require idempotency keys for listing submission, visit decisions, reports, and destructive actions.
- Rate-limit by IP, user, device, phone hash, and endpoint risk.
- Admin access requires MFA, least privilege, session expiry, sensitive-action re-authentication, and audit logs. IP allowlisting is optional but must remain configurable.
- Exact addresses must never appear in public APIs, analytics, logs, push payloads, or search results before approved contact/visit release.
- Report/support attachments and admin notes require least-privilege staff access and audit logs.
- Strip EXIF and metadata from public listing media before serving.
- Public listings are photo-only for the first public release. Keep video-ready schema/interfaces if needed, but do not expose listing video upload or playback.
- Aadhaar is completely excluded from the first public release.
- Logs and Sentry must scrub phone numbers, OTPs, tokens, addresses, message bodies, sensitive attachments, and free-form support content.
- Do not use "Verified owner", "Ownership verified", "Property-control verified", "government verified", "100% genuine", or "guaranteed safe" language unless a future approved verification system is explicitly introduced.

## 5. Privacy and Compliance Standards

- Implement privacy by default: approximate public location, masked phone numbers, protected exact address, contextual permissions, no background location.
- Keep necessary service consent separate from optional marketing consent.
- Record consent text/version/timestamp/language/source.
- Provide in-app account deletion and an external deletion request page.
- Explain deletion timing and justified retention clearly.
- Maintain retention jobs for accounts, conversations, reports, support attachments, logs, and backups.
- Apply the provisional retention baseline until legal review changes it: normal chat 2 years or justified deletion; reports/appeals 3 years; security/admin audit logs 3 years; deleted-account operational records delete/anonymize within 30 days; backups maximum rolling 30 days; documented legal holds may override ordinary retention.
- Do not send exact addresses, phone numbers, message text, sensitive attachments, or support free text to analytics.
- Use Firebase Analytics only through privacy-safe event schemas. Do not enable advertising tracking or collect exact addresses, documents, phone numbers, message content, or sensitive personal data in analytics.
- Reconfirm Apple, Google Play, DPDP, TRAI/DLT, pricing, and provider requirements before store submission and before implementing regulated flows.

## 6. Testing Standards

Every implemented feature must include:

- Server-side validation tests.
- Authorization and object-access tests.
- Loading, error, empty, and permission-denied UI states where applicable.
- Unit tests for pure domain rules.
- Integration tests for API workflows.
- Component tests for important mobile/admin forms and cards.
- End-to-end tests for critical user journeys before release.

Required coverage areas:

- Cost calculations, filters, ranking, permissions, status transitions, retention rules.
- Auth/RBAC, object access, search indexes, pagination, listing workflow, reports, idempotency, rate limits.
- Self-declaration capture, forbidden verification wording, masked contact details, quick questions, safety warnings, automated risk signals, and listing state transitions.
- Guest search, sign-in, list/approve/search, chat, visit, block/report, delete account.
- Token tampering, IDOR, upload abuse, NoSQL injection, OTP abuse, admin privilege escalation.
- Search p95, image loading, cold start, chat delivery, weak network, low-memory Android.
- English/Hindi text expansion and accessibility labels.

## 7. Documentation Standards

- Update API contracts when endpoints, DTOs, errors, or socket events change.
- Update database schema docs when collections, fields, indexes, retention, or privacy classification changes.
- Update screen inventory and user stories when workflows change.
- Document environment variables in `.env.example` without secrets.
- Document operational runbooks for backup restore, incident response, provider outage, moderation SLAs, and data deletion/export.
- Document provider budgets and alerts. Initial infrastructure target is INR 5,000/month with alerts at 50%, 75%, 90%, and 100%; critical services must not silently disable when limits are reached.
- Pull requests must describe user impact, security/privacy impact, tests run, and migration/index changes.

## 8. Release Standards

- No public release with known critical/high security issues.
- No public release with known crash/blocker in core journeys.
- Beta target: at least 99.5% crash-free sessions, API 5xx below 0.5%, search p95 under 1.5 seconds under expected load.
- Account deletion must be verified end to end.
- Privacy labels/Data safety answers must match actual SDK and backend behavior.
- Daily report/moderation/support coverage must be staffed before launch.
- Initial support hours are 9:00 AM to 8:00 PM IST every day. Critical safety reports are prioritized within one hour during support hours.
- A second backup moderator must be appointed and configured before public beta.
- Final brand clearance, legal retention review, and current store/Expo requirement revalidation are pre-launch actions.
- First active market must meet inventory, freshness, phone-verified self-declaration, response, risk-quality, and support thresholds before broad seeker marketing.
