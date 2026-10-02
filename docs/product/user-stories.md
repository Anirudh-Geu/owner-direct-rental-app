# User Stories and Acceptance Criteria

Owner-Direct Rental Marketplace

The public release is photo-only for listing media, uses an accessible polished light theme, and keeps brand/provider values configurable. No story may rely on mock production behavior. The first public release uses phone-verified self-declaration for publishers; mandatory ownership, identity, property-control, Aadhaar, lease, registry, bill, tax, or authorization-document upload is intentionally excluded.

## 1. Guest and Seeker

### US-001 Browse without account

As a guest seeker, I want to search listings before signing in so that I can decide whether the app is useful.

Acceptance criteria:

- Guest can search, filter, view public details, and share.
- Contact, chat, favorites, saved searches, reports requiring account, and visits prompt sign-in.
- Location permission is optional and manual city search works.
- Loading, empty, offline recent-results, and retry states are present.

### US-002 Sign in with OTP

As a user, I want to sign in by phone OTP so that I do not need a password.

Acceptance criteria:

- Phone format is validated.
- OTP resend timer, attempt limits, lockout, and rate-limit errors are shown.
- Backend verifies the token server-side.
- Tests cover successful sign-in, invalid OTP, lockout, and suspended account.

### US-003 Search by education or locality context

As a student seeker, I want to search near a college or landmark so that I can find practical options.

Acceptance criteria:

- Search supports city, locality, postal code, college, office hub, transit point, and landmark.
- Results show list and map with identical filters/count.
- Distance and approximate area are visible without exposing exact address.
- Zero-result state offers saved search instead of unrelated listings.

### US-004 Filter by practical rental needs

As a seeker, I want detailed filters so that I can avoid calling unsuitable properties.

Acceptance criteria:

- All plan-defined filters are available.
- Applied filters persist between list/map views.
- Filter validation prevents impossible values.
- Results use cursor loading and show skeleton/retry states.

### US-005 Understand true cost

As a seeker, I want a full cost breakdown so that I know the real monthly and move-in amount.

Acceptance criteria:

- Detail page shows base rent, maintenance, meals, electricity, water, Wi-Fi, other recurring charges, deposit, monthly total, and before-move-in estimate.
- Missing optional charges are clearly represented.
- Server calculates trusted totals.
- Unit tests cover cost calculations.

### US-006 Evaluate trust signals

As a seeker, I want self-declared trust signals explained so that I understand what the platform is and is not claiming.

Acceptance criteria:

- Detail cards show self-declared owner or self-declared PG manager, phone verified, zero brokerage claimed, and availability last confirmed date.
- Trust details explain that publisher role and zero-brokerage status are self-declared and subject to reports/moderation.
- UI never says "Verified owner", "Ownership verified", "Property-control verified", "100% genuine", "government verified", or "guaranteed safe".
- Phone numbers and exact addresses stay masked until the owner or PG manager accepts a contact or visit request.
- The configured safety warning is visible on property details, chat, and visit screens.

### US-007 Save property

As a registered seeker, I want to favorite properties so that I can compare them later.

Acceptance criteria:

- Favorite/unfavorite is idempotent.
- Favorites list handles removed, stale, or unavailable listings.
- Auth and ownership checks pass.
- Tests cover duplicate favorite prevention.

### US-008 Save search and receive alerts

As a seeker, I want saved-search alerts so that I know when new matching listings appear.

Acceptance criteria:

- User can choose instant, daily, or off.
- Alerts evaluate approved live listings only.
- User can unsubscribe/change cadence.
- Notification permission is requested contextually.

### US-009 Request contact

As a seeker, I want controlled owner contact so that I can ask about a listing safely.

Acceptance criteria:

- Requires sign-in and 18+ declaration.
- Duplicate active requests are prevented.
- Phone/exact address remain masked until owner acceptance or explicit share.
- Blocked users cannot request contact.

Phase 6 status: contact request APIs and mobile property-detail entry points are implemented. Requests require seeker sign-in, age declaration, live listing visibility, non-owner interaction, and no active block. Duplicate active contact requests are rejected. Acceptance can approve phone/exact-address sharing as flags, but Phase 6 does not expose actual phone or exact-address values in DTOs.

### US-010 Chat about a listing

As a seeker, I want listing-tied chat so that context is clear and safer.

Acceptance criteria:

- Conversation is tied to property, seeker, and owner.
- Quick questions include publisher-role confirmation, brokerage confirmation, availability, complete monthly cost, visit request, and exact-location request.
- Messages support sending, delivered, read, retry, and failure states.
- Advance-payment demands in chat generate automated risk signals.
- Reports/blocks immediately affect messaging.

Phase 6 status: listing-tied REST conversations and messages are implemented with participant checks, quick-question keys, read/delivered metadata, blocked-state enforcement, and deterministic advance-payment demand flags. Mobile conversation list/detail screens and localized quick questions are implemented. Socket.IO fanout, media messages, and report entry points remain later work.

### US-011 Schedule a visit

As a seeker, I want to request visit windows so that I can arrange inspection.

Acceptance criteria:

- Request includes date windows, visitor count, and optional note.
- Owner can accept, propose, or decline.
- Accepted visits trigger acceptance, 24-hour, and 2-hour reminders.
- Post-visit outcome is collected.

Phase 6 status: visit request create, owner accept/propose, participant cancel/complete, and outcome APIs are implemented, with valid date windows, visitor counts, blocked-user checks, and required idempotency keys for visit decisions. Mobile has a seeker visit-request form. Reminder delivery and richer owner visit-decision mobile screens remain later work.

### US-012 Delete account

As a user, I want account deletion in the app so that I can control my data.

Acceptance criteria:

- Deletion path is discoverable in account/privacy settings.
- User sees retention explanation.
- Reauthentication/confirmation is required.
- Deletion request is tracked and externally requestable from public web.

## 2. Owner and PG Manager

### US-013 Create listing draft

As an owner, I want a guided listing wizard so that I can publish without technical help.

Acceptance criteria:

- Wizard autosaves draft and shows completion.
- The flow is optimized for approximately five minutes of publisher effort.
- The publisher selects `Property owner` or `PG manager`.
- Category-specific required fields are validated.
- Draft can be resumed after app restart.
- Publishing requires phone OTP verification before submit.

### US-014 Upload guided media

As an owner, I want guided media slots so that seekers can inspect key areas.

Acceptance criteria:

- Required slots include cover, sleeping area, bathroom, kitchen/common area, and exterior/entrance.
- Uploads show progress, retry, and failure reason.
- API enforces signed upload, file type, size, count, and metadata stripping.
- Media remains pending until moderation rules allow public display.
- Public listing video upload is not exposed in the first release.
- Ownership, identity, property-control, registry, bill, tax, lease, Aadhaar, and authorization-document uploads are rejected because they are outside first-release scope.

### US-015 Accept publisher declaration

As an owner or PG manager, I want to accept a clear declaration so that I can publish quickly while understanding platform rules.

Acceptance criteria:

- The exact declaration text is shown before submission: "I declare that I am the property owner or an authorized PG manager. I do not charge brokerage, and the information provided is correct. I understand that false information may result in removal or account suspension."
- Submit is blocked unless the declaration is accepted, the publisher role is selected, zero brokerage is claimed, phone OTP is verified, required fields pass, and required photo validation passes.
- Low-risk listings move `draft -> automated_check -> live` after duplicate, spam, prohibited-content, and photograph checks pass.
- Suspicious listings move `automated_check -> pending_manual_review`.
- The declaration version, timestamp, publisher role, IP/device metadata, and listing version are audit logged.

### US-016 Manage PG beds

As a PG manager, I want room and bed inventory controls so that availability stays fresh.

Acceptance criteria:

- Units support room type, occupancy, total/available beds, gender policy, rent override, availability, and status.
- Count changes use version checks.
- Low-risk count changes can auto-approve with audit.
- Availability renewal reminders follow policy.

Phase 5 status: version-checked PG/shared inventory unit create, update, list, and delete APIs are implemented, along with a basic mobile bed availability editor. Notification reminders and richer inventory UX remain later work.

### US-017 Respond to leads

As an owner, I want a lead inbox so that I can handle contact, chat, and visits in one place.

Acceptance criteria:

- Leads show unread/contact/visit status by listing.
- Owner can accept/decline contact and accept/propose/decline visits.
- Response metrics update.
- No-response patterns can affect ranking.

Phase 6 status: owner dashboard metrics now count real contact requests, visit requests, and unread lead messages, with per-listing lead summaries. Mobile shows lead summaries and links to conversations. Response-rate calculation, ranking effects, and full owner lead inbox workflows remain later work.

### US-018 Mark rented and republish

As an owner, I want to mark a listing rented and republish later so that I do not rebuild the listing.

Acceptance criteria:

- Mark rented removes listing from public search.
- Outcome is captured.
- Republish uses saved details but requires fresh availability and review rules.
- Audit logs record status changes.

Phase 5 status: owners and PG managers can pause, renew, mark rented, and republish listings with optimistic listing versions. Non-live operational statuses are excluded from public discovery because discovery remains live-only. Fresh availability confirmation and stale suppression are implemented; richer outcome capture and notification-driven reminders remain later work.

## 3. Moderator, Admin, and Support

### US-019 Review flagged or high-risk listing

As a moderator, I want listing content, declaration, risk signals, duplicate candidates, map, reports, and history side by side so that I can make consistent decisions.

Acceptance criteria:

- Moderator can approve, request changes, reject, or escalate.
- Standardized decision reason is required.
- Supported listing reasons include approval, more information required, missing/invalid self-declaration, information mismatch, duplicate, broker/intermediary, pricing issues, misleading description, stale/unavailable property, unsafe/prohibited content, privacy exposure, inappropriate/copied media, scam/advance-payment fraud, location mismatch, and other with required notes.
- Manual review can result in `live`, `changes_requested`, or `rejected`; live listings can become `reported`, `temporarily_hidden`, `suspended`, `occupied`, or `expired`.
- Automated risk signals include repeated broker reports, many unrelated properties/cities, duplicate addresses/photos/descriptions, brokerage language, phone numbers inside images, suspicious same-device accounts, advance-payment demands, and frequent deletion/reposting.
- High-risk listing queue supports SLA visibility.

### US-020 Handle high-risk report

As a moderator, I want to quickly hide risky content and preserve report context so that users are protected.

Acceptance criteria:

- High-risk queue is prioritized with SLA timer.
- Moderator can temporarily hide listing/media, restrict account, preserve report records, and notify affected users.
- Message abuse/threat queue supports 1-hour support-hours target.
- Support hours are 9:00 AM to 8:00 PM IST every day, and critical safety reports are prioritized within one hour during those hours.
- All actions are audited.

### US-021 Manage locations without release

As an administrator, I want location controls so that I can activate markets and update landmarks without shipping an app update.

Acceptance criteria:

- Admin can manage service zones, aliases, landmarks, colleges, and defaults.
- Initial Dehradun micro-markets are configurable seed data, not hardcoded code paths.
- Changes affect autocomplete/search config after cache refresh.
- Invalid polygons or duplicate slugs are rejected.
- Audit reason is required.

### US-022 Process appeal

As a moderator/admin, I want appeals reviewed by a second reviewer so that decisions are fair.

Acceptance criteria:

- Appeal links to original decision and target.
- Second reviewer cannot silently overwrite original decision.
- Outcome is logged and user is notified.
- SLA target is 3 business days.

### US-023 Process data request

As a privacy/admin user, I want data requests tracked so that legal timelines are met.

Acceptance criteria:

- Requests support export, correction, and deletion.
- Requester reauthentication status is tracked.
- Due date and result are recorded.
- Audit log records every export/deletion action.

### US-024 Operate support tickets

As support staff, I want a ticket inbox so that users get timely help.

Acceptance criteria:

- Tickets have category, status, priority, assignee, internal notes, and response-time metrics.
- Attachments use private media rules.
- Staff permissions limit access.
- User sees ticket status and replies.

## 4. Platform Stories

### US-025 Production observability

As the operator, I want crash, API, queue, backup, and budget alerts so that production issues are visible.

Acceptance criteria:

- Sentry/logs include correlation IDs and scrub sensitive fields.
- Uptime and API 5xx alerts are configured.
- Queue retry/failure visibility exists.
- Budget alerts cover OTP, maps, media, database, and monitoring.

### US-026 Release readiness

As the product owner, I want release gates so that the public release is complete and safe.

Acceptance criteria:

- Zero critical/high security issues.
- Zero known crash/blockers in core journeys.
- Crash-free sessions at least 99.5% in beta.
- API 5xx below 0.5% and search p95 under 1.5 seconds under expected load.
- Account deletion and store disclosures match actual behavior.

### US-027 Submit public owner onboarding interest

As a property owner, I want to submit interest through the public website so that the team can help me list.

Acceptance criteria:

- Form includes privacy disclosure and consent.
- Submissions go to the application backend.
- Rate limits and abuse controls apply.
- Admin/support users can view, assign, contact, convert, dismiss, and audit submissions.

### US-028 Submit city wait-list interest

As a seeker in an inactive area, I want to join a wait-list so that I can be notified when useful inventory exists.

Acceptance criteria:

- Form captures city/locality interest without requiring exact location.
- Privacy disclosure and consent are required.
- Submissions appear in admin with city/locality filters.
- Analytics use privacy-safe event fields only.

### US-029 Configure required listing fields

As an administrator, I want category-specific required-field matrices so that validation can evolve without an app release.

Acceptance criteria:

- Each property category has a versioned required-field matrix.
- Backend enforces active matrix rules.
- Mobile uses the API-provided matrix for wizard guidance.
- Changes are audited and tested against listing submission.

### US-030 Monitor provider budgets

As an administrator, I want provider budget alerts so that OTP, maps, media, database, and monitoring spend does not surprise us.

Acceptance criteria:

- Initial production target is INR 5,000 per month.
- Alerts trigger at 50%, 75%, 90%, and 100% of configured provider budgets.
- Emergency spending ceilings are configurable.
- Critical services are not silently disabled at a threshold.
