# Software Requirements Specification

Owner-Direct Rental Marketplace

## 1. Purpose

This Software Requirements Specification defines the complete production scope for an owner-direct rental marketplace for Android, iOS, web administration, and required public compliance pages. It is derived from `Complete_app_plan.docx` plus the later confirmed product decisions in `docs/DECISIONS.md`.

"OwnerDirect" is only a temporary internal project codename. The final app name, branding, bundle/package identifiers, email addresses, website URLs, support contacts, and public copy must remain configurable until final brand clearance.

The latest trust decision deliberately replaces mandatory document-based verification with a phone-verified self-declaration model to reduce publisher friction and improve property supply. The app shall not collect mandatory ownership, property, identity, authorization, Aadhaar, registry, electricity bill, property-tax receipt, lease, management, or similar documents during signup or listing in the first public release.

## 2. Product Scope

The product is a rental discovery and connection marketplace for India. It supports owner-direct and authorized-PG-manager listings for PG beds, shared rooms, independent rooms, 1RK or studio units, flats, and independent houses. The public release must include the full approved scope and may be built through private milestones only. No incomplete public release is allowed.

### 2.1 In Scope

- Android and iOS app from one Expo React Native TypeScript codebase.
- Responsive React TypeScript admin console.
- Public web pages for privacy, terms, safety, deletion, support, trust/badge explanation, owner onboarding, and wait-list.
- Phone OTP authentication, seeker profiles, owner profiles, PG manager profiles, moderator/admin roles, and role-based access.
- Simple OLX-like listing creation with drafts, autosave, required-field validation, guided photographs, self-declaration, automated checks, ordinary moderation, reports, appeals, and audit logs.
- Seeker search, filters, map/list discovery, details, favorites, saved searches, alerts, chat, contact requests, visit requests, reporting, blocking, privacy controls, export request, and account deletion.
- Owner/PG-manager listing management, room/bed inventory, lead inbox, visit management, performance insights, mark-occupied/republish controls, and availability renewal.
- Trust and safety workflows including phone verification, publisher self-declaration display, zero-brokerage claim display, freshness checks, fraud signals, manual review for suspicious listings, reports, appeals, support tickets, and audit logs.
- Production validation, permission checks, loading states, error states, automated tests, observability, backup/restore, retention jobs, and store-compliance material.

### 2.2 Out of Scope for First Public Release

- Mandatory document upload for ownership, identity, authorization, property control, Aadhaar, registry papers, electricity bills, tax receipts, lease agreements, or PG authorization.
- Optional hidden or unused document-based verification functionality.
- "Verified owner", "ownership verified", "property-control verified", or similar public wording.
- Rent, deposit, escrow, or payment collection.
- Rental-agreement execution.
- Property buying or selling.
- Broker accounts, broker listings, or paid lead marketplace.
- Lending, insurance, automated credit checks, automated tenant background checks, or legal-title guarantees.
- Commercial real estate.
- Anonymous public feeds, random chat, or open roommate social networking.
- Sponsored placement or monetization in the public launch.
- Public listing video upload or playback in the first release.

## 3. Users and Roles

| Role | Description | Required permissions |
| --- | --- | --- |
| Guest seeker | Browses before account creation | Search, filter, view public details, share |
| Registered seeker | Finds, compares, contacts, and visits listings | Favorites, saved searches, chat, contact requests, visit booking, reports, blocks, profile, privacy |
| Owner | Self-declared property owner | Create/manage owned listings, leads, chats, visits, availability, declaration, insights |
| PG manager | Self-declared authorized PG manager | Owner permissions plus room types, bed counts, meals/rules, optional displayed staff contact |
| Moderator | Keeps marketplace safe | Review suspicious listings, reports, appeals, users, support, and ordinary content moderation |
| Administrator | Operates platform | All moderation permissions plus users, locations, policies, metrics, feature flags, configuration, audit |

## 4. Functional Requirements

### 4.1 Authentication and Onboarding

| ID | Requirement |
| --- | --- |
| FR-001 | The system shall allow guest browsing without sign-in. |
| FR-002 | The system shall require authentication before saving, contacting, chatting, booking visits, authenticated reporting, or listing property. |
| FR-003 | The system shall use an OTP-provider abstraction with Firebase Authentication phone OTP as the initial provider. |
| FR-004 | The backend shall verify every configured OTP-provider identity token server-side before granting access to protected APIs or real-time sockets. |
| FR-005 | Phone OTP verification shall be mandatory before publishing a listing. |
| FR-006 | The system shall require users who initiate contact or list property to confirm they are at least 18 years old. |
| FR-007 | The system shall provide role choice between "Find a place" and "List/manage a property" and allow later role switching. |
| FR-008 | The system shall support English and Hindi at launch, with all UI copy stored in translation files. |
| FR-009 | The system shall request permissions contextually: location for near-me search, camera/gallery for listing photos, and notifications after saved-search or conversation actions. |
| FR-010 | The system shall support manual city entry when location permission is declined. |
| FR-011 | The system shall enforce OTP abuse controls including resend timer, per-number/device/IP rate limits, attempt lockout, CAPTCHA or app attestation where configured, and alerting. |

### 4.2 Search and Discovery

| ID | Requirement |
| --- | --- |
| FR-012 | The system shall support search by state, city, locality, postal code, university, college, office hub, transit point, and landmark. |
| FR-013 | The admin panel shall support adding all Indian states, cities, localities, colleges, landmarks, aliases, and service areas. |
| FR-014 | The system shall support six listing categories: PG/hostel bed, shared room, independent room, 1RK/studio, flat, and independent house. |
| FR-015 | The system shall provide list and map search views using the same filters, sort order, and result count. |
| FR-016 | Filters shall include monthly rent, total first-month cost, deposit, property type, room sharing, gender policy, tenant preference, availability date, furnishing, meals, attached bathroom, AC, Wi-Fi, laundry, parking, power backup, pets, cooking, smoking, curfew, visitor policy, distance, and trust signals. |
| FR-017 | Sort options shall include recommended, newest, rent low/high, distance, and recently availability-confirmed. |
| FR-018 | Search result cards shall show photo, rent, total monthly estimate, type/occupancy, locality or distance, availability, self-declared publisher role, phone verified, zero brokerage claimed, and availability last confirmed date. |
| FR-019 | Search shall use cursor pagination or equivalent incremental loading. |
| FR-020 | Search screens shall provide skeleton loading, retry errors, offline recent-results state, and honest zero-results states. |
| FR-021 | If an area lacks inventory, the system shall collect a saved search or wait-list signal and shall not present unrelated distant listings as matches. |
| FR-022 | The initial ranking shall be rules-based: match quality 35%, freshness 20%, trust/risk signals 15%, distance 10%, listing completeness 10%, owner response reliability 10%. |
| FR-023 | Ranking shall apply hard filters first and penalize unresolved reports, repeated no-response, suspected duplicates, stale availability, broker reports, and high-risk publisher patterns. |
| FR-024 | Sponsored placement shall be disabled during the free launch. |

### 4.3 Saved Searches and Favorites

| ID | Requirement |
| --- | --- |
| FR-025 | Registered seekers shall be able to favorite and unfavorite properties. |
| FR-026 | Registered seekers shall be able to create, edit, pause, resume, and delete saved searches. |
| FR-027 | Saved searches shall support alert cadence values of instant, daily, and off. |
| FR-028 | Saved-search alerts shall include an unsubscribe or alert-off control. |
| FR-029 | Saved searches shall evaluate live listings only. |

### 4.4 Property Detail

| ID | Requirement |
| --- | --- |
| FR-030 | Property detail shall include a photo gallery with room labels. Public listing video upload and playback shall not be exposed in the first public release. |
| FR-031 | Property detail shall include a media-report action. |
| FR-032 | Property detail shall show base rent, maintenance, meal charge, electricity method, water, Wi-Fi, other recurring charges, deposit, estimated monthly total, and estimated amount due before move-in. |
| FR-033 | Property detail shall show room/bed availability, sharing count, move-in date, furnishing, amenities, house rules, preferred tenant, minimum stay, notice period, and lock-in if any. |
| FR-034 | Public detail shall show approximate location, landmark distances, neighborhood notes, and open-in-maps directions without exposing protected exact address. |
| FR-035 | Property detail shall show self-declared owner or self-declared PG manager, phone verified, zero brokerage claimed, and availability last confirmed date. |
| FR-036 | Property detail shall never display "Verified owner", "Ownership verified", "Property-control verified", or similar wording in the first public release. |
| FR-037 | Property detail shall show owner/manager response rate, typical response time, active listings, member since, and allowed trust signals. |
| FR-038 | The system shall not show ratings until enough verified interactions exist and the rating policy is defined. |
| FR-039 | Property detail shall provide Request contact, Chat, Schedule visit, Save, Share, and Report actions. |
| FR-040 | Property detail shall display: "Never pay rent, deposit, token money or booking charges before inspecting the property and confirming the person's authority." |

### 4.5 Listing Creation and Management

| ID | Requirement |
| --- | --- |
| FR-041 | Owners and PG managers shall create listings through a simple advertisement-style flow with drafts, autosave, and a visible completion state. |
| FR-042 | Property posting shall target approximately five minutes. |
| FR-043 | Listing shall collect category and publisher role: Property owner or PG manager. |
| FR-044 | Listing shall collect map pin and structured address and allow public approximate-area display. |
| FR-045 | Listing shall collect property details, room types, bed counts, furnishing, floor, and size where relevant. |
| FR-046 | Listing shall collect rent, all recurring charges, deposit, availability, minimum stay, and notice period. |
| FR-047 | Listing shall collect amenities, meals, policies, tenant/gender preferences, and house rules. |
| FR-048 | Listing shall collect guided photos including cover, sleeping area, bathroom, kitchen/common area, and exterior/entrance. Public video upload shall not be exposed in the first public release. |
| FR-049 | Listing shall require the publisher declaration text exactly as recorded in `docs/DECISIONS.md` before posting. |
| FR-050 | The listing flow shall not ask for mandatory ownership, property-control, identity, Aadhaar, registry, bill, tax receipt, lease, management, or authorization documents. |
| FR-051 | Listing drafts shall autosave and be resumable. |
| FR-052 | Low-risk listings shall publish immediately after phone verification, backend required-field validation, photograph validation, duplicate/spam checks, and prohibited-content checks. |
| FR-053 | Suspicious or high-risk listings may enter manual review instead of publishing immediately. |
| FR-054 | Owners and PG managers shall be able to edit, pause, mark occupied, change bed count, renew availability, duplicate prior room type, view leads, schedule visits, block a seeker, and republish. |
| FR-055 | Material edits shall run automated checks and may trigger manual review depending on risk. |
| FR-056 | Harmless availability or count changes may be auto-approved with audit logging. |
| FR-057 | Public search shall only expose live listings that are not temporarily hidden, suspended, expired, deleted, or suppressed. |

### 4.6 Units and PG Inventory

| ID | Requirement |
| --- | --- |
| FR-058 | PG and shared accommodation listings shall support room types, occupancy, total beds, available beds, gender policy, rent override, availability date, and status. |
| FR-059 | Inventory changes shall use optimistic concurrency to prevent lost updates. |
| FR-060 | PG inventory availability shall require reconfirmation at least every 7 days unless the final policy changes. |
| FR-061 | Room/flat availability shall require reconfirmation at least every 14 days unless the final policy changes. |
| FR-062 | Listings that miss availability reminders shall be suppressed or expired according to policy. |

### 4.7 Media

| ID | Requirement |
| --- | --- |
| FR-063 | Listing media uploads shall use short-lived signed upload parameters. |
| FR-064 | The system shall cap media size, count, and accepted MIME/file signatures. |
| FR-065 | Public media shall strip EXIF and other metadata before serving. |
| FR-066 | Public listing photos shall be served from CDN transformations in multiple sizes. |
| FR-067 | Media shall pass photograph validation and moderation rules before appearing publicly. |
| FR-068 | First-release listing media shall not include mandatory or optional ownership/identity/property-control document upload. |

### 4.8 Chat, Contact, Blocks, and Reports

| ID | Requirement |
| --- | --- |
| FR-069 | Anonymous chat shall not be allowed. |
| FR-070 | Every conversation shall be tied to a listing and authorized seeker/owner or PG manager participants. |
| FR-071 | The system shall provide one-tap chat questions: "Are you the property owner or PG manager?", "Do you charge any brokerage?", "Is the property still available?", "What is the complete monthly cost?", "Can I visit the property?", and "Can you share the exact location?" |
| FR-072 | Phone numbers and exact addresses shall remain masked until an owner or PG manager accepts a contact or visit request. |
| FR-073 | Users shall be able to report a message, report a listing/media item/user, block another account, and end a conversation. |
| FR-074 | Blocking shall immediately prevent new messages and contact requests between the blocked parties. |
| FR-075 | Conversations shall track unread counts, delivered timestamps, read timestamps, moderation flags, and participant state. |
| FR-076 | Message APIs and sockets shall authorize every conversation membership check server-side. |
| FR-077 | Chat screens shall display the safety warning defined in FR-040. |

### 4.9 Visit Scheduling

| ID | Requirement |
| --- | --- |
| FR-078 | A visit request shall include date window, number of visitors, and optional note. |
| FR-079 | Owners and PG managers shall be able to accept, propose another time, or decline a visit request. |
| FR-080 | The system shall provide one-tap cancel and reschedule flows. |
| FR-081 | The system shall send reminders at acceptance, 24 hours before, and 2 hours before. |
| FR-082 | The system shall collect post-visit outcomes: unsuitable, considering, applied, moved in, or safety issue. |
| FR-083 | Visit screens shall display the safety warning defined in FR-040. |

### 4.10 Notifications

| ID | Requirement |
| --- | --- |
| FR-084 | The system shall support push and in-app notifications for new matching listings, chat messages, contact/visit status, listing review/expiry, and availability confirmation. |
| FR-085 | Tips/promotions shall be off by default and require separate marketing consent. |
| FR-086 | Users shall be able to mute conversations. |
| FR-087 | Admins shall manage transactional templates, saved-search campaigns, rate caps, localization, and delivery statistics. |
| FR-088 | Notification sending shall support retry, provider IDs, attempt counts, and failure visibility. |

### 4.11 Trust, Self-Declaration, and Safety

| ID | Requirement |
| --- | --- |
| FR-089 | Only property owners and authorized PG managers shall be permitted by platform policy. |
| FR-090 | The system shall use a phone-verified self-declaration model for first-release property posting. |
| FR-091 | The app shall not collect mandatory ownership, property, identity, authorization, Aadhaar, registry, electricity bill, property-tax receipt, lease, or management documents during signup or listing. |
| FR-092 | Public listing trust signals shall be limited to self-declared owner/PG manager, phone verified, zero brokerage claimed, availability last confirmed date, and other non-document-based safety signals approved later. |
| FR-093 | The system shall not use misleading wording such as "verified owner", "ownership verified", "property-control verified", "government verified", "100% genuine", or "guaranteed safe". |
| FR-094 | Automated risk signals shall include repeated broker reports, many unrelated properties/cities, duplicate addresses/photos/descriptions, brokerage/commission/service-fee language, phone numbers inside images, multiple suspicious accounts from the same device, advance-payment demands in chat, and frequent listing deletion/reposting. |
| FR-095 | The fraud system shall support duplicate detection using normalized address, phone/device graph, image perceptual hashes, and similar text. |
| FR-096 | The fraud system shall flag price anomalies and request correction or review instead of auto-rejecting by default. |
| FR-097 | The fraud system shall flag location mismatch between structured address, pin, listing text, and photos where detectable. |
| FR-098 | Risk score shall route low-risk listings to immediate publishing and high-risk listings/reports to manual review. |
| FR-099 | Confirmed brokers, fake publishers, and repeat offenders may be warned, suspended, or permanently banned. |

### 4.12 Moderation, Appeals, and Admin Operations

| ID | Requirement |
| --- | --- |
| FR-100 | Automated listing checks shall support publish, pending manual review, changes requested, rejected, temporarily hidden, suspended, occupied, and expired outcomes according to the listing state flow. |
| FR-101 | Manual listing review shall support approve/live, request changes, reject with reason, temporarily hide, suspend, or restore using standardized listing decision reasons. |
| FR-102 | New suspicious listing review target shall be within 12 business hours. |
| FR-103 | High-risk listing/report target shall be within 2 hours during support hours, with critical safety reports prioritized within 1 hour during support hours. |
| FR-104 | Message abuse/threat target shall be within 1 hour during support hours. |
| FR-105 | Appeals shall be handled within 3 business days by a second reviewer, with decision logged. |
| FR-106 | Privacy/data requests shall be acknowledged promptly and completed within applicable legal timelines. |
| FR-107 | Admin dashboard shall show active/fresh listings, new seekers/owners, zero-result searches, contacts, visits, reports, risk queues, and moderation backlog by city. |
| FR-108 | Admin listing review shall show public listing, automated flags, duplicate candidates, map, change history, reports, and standardized decision reasons. |
| FR-109 | Admin user management shall support phone verification status, device/account links, warnings, suspension, ban, appeal, data request, and audit history. |
| FR-110 | Admin report and conversation review shall show minimum necessary message context, reporter notes, attachments, outcomes, and response templates. |
| FR-111 | Admin location controls shall activate/deactivate service zones, aliases, landmarks, colleges, and local filter defaults without app release. |
| FR-112 | Admin support shall provide ticket inbox, categories, internal notes, assignment, status, and response-time measurement. |
| FR-113 | Admin feature flags and remote configuration shall support safe rollout, maintenance mode, and minimum supported app version. |
| FR-114 | Admin audit log shall be append-only for automated checks, moderation, role changes, exports, deletions, bans, suspensions, and sensitive actions. |
| FR-115 | Admin security shall require MFA, role-based permissions, session expiry, audit logs, and re-authentication for sensitive actions. Optional IP allowlisting shall be configurable but not required initially. |

### 4.13 Privacy, Data Rights, and Compliance Pages

| ID | Requirement |
| --- | --- |
| FR-116 | The product shall publish Privacy Notice, Terms of Use, Community/Listing Standards, Trust and Badge Explanation, Safety Center, Account Deletion, Grievance/Support, Contact, owner onboarding, and wait-list pages over HTTPS. |
| FR-117 | The app shall provide in-app account deletion. |
| FR-118 | The product shall provide an external web deletion request page for app-store compliance. |
| FR-119 | Account deletion shall explain immediate deletion and justified retention. |
| FR-120 | The system shall support authenticated data export requests. |
| FR-121 | The system shall record consent text, version, timestamp, language, source, and withdrawal where applicable. |
| FR-122 | The system shall maintain retention schedules for accounts, conversations, reports, appeals, audit logs, deleted-account operational records, and backups. |
| FR-123 | The system shall document processors including Firebase/Google, MongoDB, Cloudinary, hosting, crash analytics, email/SMS, and support systems. |
| FR-124 | The system shall provide grievance/support contact and lawful request handling process. |
| FR-125 | Public owner onboarding and wait-list forms shall submit to the application's own backend, include consent and privacy disclosure, enforce rate limits, and be visible in the admin panel. |

### 4.14 Analytics and Metrics

| ID | Requirement |
| --- | --- |
| FR-126 | The north-star metric shall be confirmed successful rental connections per active micro-market per month. |
| FR-127 | The analytics schema and provider-independent analytics interface shall be defined before coding and shared by mobile, API, admin, and public web where applicable. Firebase Analytics shall be the initial product analytics provider and Sentry shall be the initial crash/error monitoring provider. |
| FR-128 | Analytics shall measure supply, demand, liquidity, trust, quality, and later economics. |
| FR-129 | Analytics shall not include exact addresses, phone numbers, message text, sensitive attachment data, or free-form support content. |
| FR-130 | Dashboards shall measure supply, demand, liquidity, trust, quality, and cost from day one. |

### 4.15 Public Release and Market Activation

| ID | Requirement |
| --- | --- |
| FR-131 | The app shall be technically selectable for all Indian states and cities, while cities are marked active only after operational thresholds are met. |
| FR-132 | Initial activation shall focus on Dehradun, specifically Clement Town and Graphic Era University area; Prem Nagar, Nanda Ki Chowki and UPES area; Sudhowala and Chakrata Road student area; Mussoorie Diversion Road and DIT University area; and Ballupur and Kaulagarh area. |
| FR-133 | Broad seeker marketing shall not begin until at least 300 quality fresh listings exist in the first launch region. |
| FR-134 | Opening a micro-market shall require at least 100 fresh relevant listings or 300 PG beds, moderation/support coverage, and owner response above 70%. |
| FR-135 | Marketing to seekers shall require zero-result rate under 25% for top searches and a freshness/trust audit. |
| FR-136 | Expansion within a city shall require at least 20 confirmed connections per month, median owner response under 4 hours, and controlled report rate. |
| FR-137 | Adding a next city shall require repeatable onboarding playbook, city operator/partner, and 90 days of cash/support capacity. |
| FR-138 | No placeholder text, test listings, or mock functionality shall be present in production. |
| FR-139 | Required listing fields shall be driven by a configurable category-specific required-field matrix and enforced by the backend, not hardcoded only in the mobile UI. |
| FR-140 | At launch, each property shall have one owner or PG-manager account with an optional displayed staff contact. The data model shall support future multiple staff accounts and permissions without migration-heavy redesign. |

## 5. Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-001 | Production release shall contain the full in-scope product, not an incomplete MVP. |
| NFR-002 | Every implemented feature shall include validation, error handling, loading states, permission checks, and automated tests. |
| NFR-003 | API versioning shall use `/api/v1`. |
| NFR-004 | API responses shall use consistent JSON envelopes, machine-readable error codes, and correlation IDs. |
| NFR-005 | Every input shall be validated server-side with Zod/Joi or equivalent. |
| NFR-006 | The backend shall never trust client role, price calculation, publisher declaration, ownership claim, exact-address access, or media IDs. |
| NFR-007 | Idempotency keys shall be required for listing submission, visit decisions, reports, and destructive actions. |
| NFR-008 | Rate limits shall apply by IP, user, device, phone hash, and endpoint risk, with stricter limits for OTP, chat, contact, reports, and public forms. |
| NFR-009 | Listing and inventory edits shall use optimistic concurrency. |
| NFR-010 | Public DTOs, owner DTOs, and admin DTOs shall be separate. |
| NFR-011 | Search p95 shall be under 1.5 seconds under expected launch load. |
| NFR-012 | API 5xx rate shall stay below 0.5% during beta/release gate evaluation. |
| NFR-013 | Crash-free sessions shall be at least 99.5% during beta. |
| NFR-014 | The product shall support low-end Android devices and weak networks through compressed media, thumbnails, recent-search cache, and pagination. |
| NFR-015 | Mobile critical journeys shall pass on at least one low-end Android, one mainstream Android, one small iPhone, and one current large iPhone. |
| NFR-016 | Accessibility shall target WCAG 2.2 AA-inspired contrast, focus behavior, screen-reader labels, dynamic type, and no color-only status. |
| NFR-017 | Admin console shall support keyboard navigation and meaningful form error summaries. |
| NFR-018 | Touch targets shall be at least 44 x 44 pt on iOS and 48 x 48 dp on Android. |
| NFR-019 | Hindi localization shall be tested for text expansion, dates, currency, phone numbers, and Indian address formats. |
| NFR-020 | The system shall never require precise location and shall provide searchable/manual alternatives for map tasks. |
| NFR-021 | Public listings shall be photo-only for the first public release. Video-ready interfaces may exist only if no hidden upload flow is built. |
| NFR-022 | TLS shall be used everywhere and HSTS shall be enabled on web surfaces. |
| NFR-023 | The system shall enforce secure headers, strict CORS, dependency scanning, secret management, and environment separation. |
| NFR-024 | Admin access shall require MFA, least privilege, session expiry, re-authentication for sensitive actions, and audit logs. IP allowlisting shall remain optional and configurable. |
| NFR-025 | Database/storage encryption at rest shall be enabled. |
| NFR-026 | Exact addresses and sensitive operational records shall be additionally application-encrypted where justified. |
| NFR-027 | The API shall include injection prevention, payload caps, request timeouts, NoSQL query sanitization, SSRF-safe URL handling, and file signature validation. |
| NFR-028 | Sentry/logs shall scrub phone numbers, OTPs, tokens, addresses, message bodies, private support content, and sensitive operational data. |
| NFR-029 | Daily automated backups shall be configured where the paid tier supports it, with monthly restore tests. |
| NFR-030 | Deletion shall propagate to backups according to documented policy. |
| NFR-031 | Background jobs shall handle stale listings, reminders, saved-search alerts, notification retries, retention deletion, provider budget alerts, and analytics rollups. |
| NFR-032 | MongoDB shall use geospatial and compound indexes for status, availability, type, price, and freshness. |
| NFR-033 | Search responses shall use projections and precomputed card fields and shall never include exact addresses, private moderation notes, or non-public operational data. |
| NFR-034 | API instances shall be horizontally scalable. |
| NFR-035 | Socket.IO shall support Redis adapter and sticky sessions or an equivalent managed real-time design when scaled. |
| NFR-036 | Public configuration, popular locality results, and rate-limit counters may be cached in Redis when volume requires it. |
| NFR-037 | Search shall remain on MongoDB until latency or faceting needs justify OpenSearch/Typesense. |
| NFR-038 | Environments shall be separated into dev, staging, and production. |
| NFR-039 | CI shall run lint, typecheck, unit tests, integration tests, security checks, and build validation before release. |
| NFR-040 | Release shall have zero open critical/high security issues and zero known crash/blocker in core journeys. |
| NFR-041 | Store privacy/data safety answers shall match actual SDK behavior. |
| NFR-042 | Account deletion shall be verified end to end before release. |
| NFR-043 | Moderation/report/block flows and daily support coverage shall be live before release. |
| NFR-044 | Uptime, crash, backup, restore, queue retry, budget, and incident alerts shall have assigned owners. |
| NFR-045 | Cost controls shall include quotas, usage alerts, compression, caching, abuse limits, and explicit spend caps for OTP, maps, media, and cloud. |
| NFR-046 | Initial target infrastructure budget shall be INR 5,000 per month, with provider budget alerts at 50%, 75%, 90%, and 100%, plus a configurable emergency spending ceiling. Critical services shall not be silently disabled when a limit is reached. |
| NFR-047 | Initial platform targets shall be Android 10/API 29 and above and iOS 15 and above unless the selected current stable Expo SDK requires a higher minimum, in which case the Expo-supported minimum shall be documented and used. |
| NFR-048 | The public release shall use an accessible polished light theme. The design system shall be theme-ready, and system dark-mode settings shall not make screens unreadable. |
| NFR-049 | App name, branding, package identifiers, public URLs, email addresses, emergency contacts, support addresses, budget thresholds, and moderator identities shall be environment/configuration values, not hardcoded product constants. |
| NFR-050 | OTP, map, media, and analytics integrations shall be behind provider interfaces to allow replacement without substantial client rewrites. |

## 6. Confirmed Product and Technical Decisions

The 20 first-pass questions and the later property-posting change are resolved in `docs/DECISIONS.md`. These decisions are now baseline requirements:

- Internal codename: OwnerDirect only; final brand remains configurable and requires pre-launch clearance.
- First launch market: Dehradun with five configured micro-markets.
- Initial providers: Firebase Authentication phone OTP, Google Maps Platform, Cloudinary, Firebase Analytics, and Sentry, each behind replaceable interfaces where relevant.
- Publisher trust model: phone-verified self-declaration, not mandatory document verification.
- Aadhaar and all mandatory ownership/identity/property-control/authorization document uploads are excluded from the first public release.
- Anirudh Choudhary is the initial primary administrator/moderation operator; a backup moderator must be appointed before public beta.
- Support hours are 9:00 AM to 8:00 PM IST every day; critical safety reports are prioritized within 1 hour during support hours.
- Launch uses one owner/PG-manager account per property with optional displayed staff contact and future-ready staff modeling.
- Required listing fields are backend-enforced through configurable category matrices.
- Public release uses a polished accessible light theme, with theme-ready foundations but no full dark-mode requirement.
- Platform target is Android 10/API 29+ and iOS 15+ unless the selected Expo SDK requires higher.
- Individual developer-account assumption is used initially, with organization migration documented later.
- Public website includes owner onboarding and wait-list forms backed by the API and visible in admin.
- Infrastructure budget target is INR 5,000/month with provider alerts at 50%, 75%, 90%, and 100%.
- Public listings are photo-only at launch.
- Standardized moderation decision reasons and report categories are defined below.

### 6.1 Initial Dehradun Micro-Markets

1. Clement Town and Graphic Era University area.
2. Prem Nagar, Nanda Ki Chowki and UPES area.
3. Sudhowala and Chakrata Road student area.
4. Mussoorie Diversion Road and DIT University area.
5. Ballupur and Kaulagarh area.

### 6.2 Retention Policy Requiring Legal Review

This policy is provisional and requires legal review before production.

| Data category | Retention |
| --- | --- |
| Normal chat messages | Retain for 2 years or until justified deletion |
| Reports and appeal records | Retain for 3 years |
| Security and admin audit logs | Retain for 3 years |
| Deleted-account operational records | Delete or anonymize within 30 days |
| Backups | Maximum rolling retention of 30 days |
| Legal disputes or lawful requests | Documented legal hold may override ordinary retention |

### 6.3 Standardized Listing Decision Reasons

- Approved.
- More information required.
- Self-declaration missing or invalid.
- Information mismatch.
- Duplicate listing.
- Broker or unauthorized intermediary.
- Incorrect or hidden pricing.
- Misleading description.
- Property unavailable or stale.
- Prohibited or unsafe content.
- Privacy-sensitive information exposed.
- Inappropriate or copied media.
- Suspected scam or advance-payment fraud.
- Location mismatch.
- Other reason requiring moderator notes.

### 6.4 Report Categories

- Broker pretending to be owner.
- Brokerage demanded.
- Fake listing.
- Duplicate listing.
- Incorrect price or hidden charges.
- Property unavailable.
- Wrong property information.
- Wrong or copied photographs.
- Advance payment requested.
- Harassment or threat.
- Unsafe property or visit.
- Spam.
- Other.

### 6.5 Initial Required-Field Matrix

The backend shall store these rules as configurable required-field matrices by property category. Mobile may use the matrix for wizard guidance, but backend validation is authoritative.

| Category | Required fields |
| --- | --- |
| All categories | Category, publisher role, title, structured address, map pin, city, locality, approximate-public-location choice, base rent, deposit, all recurring charge fields or explicit zero/not applicable, availability date, minimum stay or explicit none, notice period or explicit none, furnishing status where relevant, amenities, tenant preference where relevant, house rules, required guided photos, zero-brokerage claim, publisher declaration, terms acceptance |
| PG/hostel bed | Room type, occupancy/sharing count, total beds, available beds, gender policy, meals policy, curfew policy, visitor policy, bathroom access, Wi-Fi, laundry, power backup where applicable |
| Shared room | Sharing count, bed/space availability, gender policy, tenant preference, bathroom access, cooking policy, visitor policy |
| Independent room | Room availability, bathroom access, cooking policy, visitor policy, floor where applicable, furnishing |
| 1RK/studio | Unit availability, kitchen/cooking setup, bathroom, furnishing, floor, size where available, utility charging method |
| Flat | BHK/room count, bathroom count, furnishing, floor, size where available, family/bachelor preference where applicable, parking where applicable |
| Independent house | Room count/BHK, bathroom count, furnishing, floors, size where available, parking where applicable, family/bachelor preference where applicable |

The matrix may be refined after real owner/seeker interviews, but changes must be versioned, audited, tested, and applied server-side.

## 7. Key State Machines

### 7.1 Property State

`draft -> automated_check -> live`

Additional branches:

- `automated_check -> pending_manual_review`
- `pending_manual_review -> live`
- `pending_manual_review -> changes_requested`
- `pending_manual_review -> rejected`
- `live -> reported`
- `live -> temporarily_hidden`
- `live -> suspended`
- `live -> occupied`
- `live -> expired`
- `changes_requested -> automated_check`

Appeals create new review decision records linked to the original decision and never overwrite history.

### 7.2 Visit State

`requested -> accepted | owner_proposed | declined | seeker_cancelled | owner_cancelled -> completed -> outcome_recorded`

### 7.3 Report State

`submitted -> triaged -> investigating -> action_taken | dismissed | escalated -> closed -> appealed_optional`

### 7.4 Data Request State

`submitted -> requester_authentication_required -> authenticated -> processing -> fulfilled | rejected_with_reason -> closed`

## 8. External and Compliance References Checked

The plan document states that fees, quotas, policies, and laws must be reconfirmed before implementation and submission. During the planning pass, the following official references were checked and should remain living references:

- Apple App Review Guidelines and account deletion guidance: https://developer.apple.com/app-store/review/guidelines/ and https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Google Play User Data and account deletion requirements: https://support.google.com/googleplay/android-developer/answer/10144311 and https://support.google.com/googleplay/android-developer/answer/13327111
- Google Play testing requirements for new personal developer accounts: https://support.google.com/googleplay/android-developer/answer/14151465
- DPDP Act/Rules references through MeitY/IndiaCode: https://www.meity.gov.in/content/digital-personal-data-protection-act-2023-dpdp-act and https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa
- TRAI sender guidance for DLT/header/template requirements: https://www.trai.gov.in/advice-to-senders
- Expo SDK support reference checked during the platform decision update: https://docs.expo.dev/versions/latest/

## 9. Remaining Pre-Launch Actions

The prior open questions are resolved. The following are genuine pre-launch actions rather than unresolved requirements:

| ID | Action | Timing |
| --- | --- | --- |
| PLA-001 | Complete final brand, trademark, domain, app-store name, social-handle, package identifier, public URL, and email clearance. | Before store metadata and public release |
| PLA-002 | Obtain legal review of retention, privacy notice, terms, declaration wording, grievance process, content/moderation policy, limitation of liability, and deletion/export workflows. | Before production |
| PLA-003 | Appoint and configure a second backup moderator. | Before public beta |
| PLA-004 | Reconfirm selected Expo SDK minimum OS support and current Apple/Google submission rules. | During implementation setup and before submission |
| PLA-005 | Configure real emergency contacts, support addresses, budget thresholds, provider quotas, and legal/grievance contacts per environment. | Before beta |
| PLA-006 | Decide whether developer account remains individual or moves to organization. | Before final store identity and public launch |
