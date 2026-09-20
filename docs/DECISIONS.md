# Product and Technical Decisions

Owner-Direct Rental Marketplace

These decisions are the current planning baseline unless explicitly changed later. The product remains planning-only at this stage; no application implementation has begun.

## Current Final Decisions

| ID | Decision |
| --- | --- |
| Q-001 Brand | Use "OwnerDirect" only as a temporary internal project codename. App name, package identifiers, email addresses, website URLs, and branding must be configurable. Do not treat OwnerDirect as the final cleared brand. Final trademark, domain, and app-store name checks remain a pre-launch action. |
| Q-002 First launch market | First launch remains Dehradun. Initial micro-markets are: Clement Town and Graphic Era University area; Prem Nagar, Nanda Ki Chowki and UPES area; Sudhowala and Chakrata Road student area; Mussoorie Diversion Road and DIT University area; Ballupur and Kaulagarh area. Admin must still support adding all Indian states, cities, localities, colleges, and landmarks. |
| Q-003 OTP | Create an OTP-provider abstraction. Use Firebase Authentication phone OTP initially. The architecture must allow another India-compliant provider to be added later without substantial mobile-app changes. |
| Q-004 Maps | Use Google Maps Platform initially for maps, places, geocoding, and directions. Put map functionality behind a provider abstraction with quotas, caching, and usage alerts. |
| Q-005 Media | Use Cloudinary initially with signed uploads, EXIF removal, image compression, CDN transformations, and replaceable media-provider interfaces. First-release public listing media is photo-only. Do not build hidden ownership, identity, property-control, Aadhaar, lease, registry, bill, or authorization document upload functionality. |
| Q-006 Retention | Remove evidence-retention requirements for first-release property posting because mandatory document verification is no longer part of launch scope. Retain normal chat messages for 2 years or until justified deletion; reports and appeal records for 3 years; security/admin audit logs for 3 years; deleted-account operational records must be deleted or anonymized within 30 days; backups have maximum rolling retention of 30 days; documented legal holds may override ordinary retention. Legal review remains required before production. |
| Q-007 Publisher trust model | Replace document verification with a phone-verified self-declaration model. Only property owners and authorized PG managers are permitted by platform policy, but the app shall not collect mandatory ownership, property, identity, authorization, Aadhaar, registry, electricity bill, property-tax receipt, lease, or management documents during signup or listing. |
| Q-008 Moderation | Anirudh Choudhary is the initial primary administrator and moderation operator. A second backup moderator must be appointed before public beta. Moderator identities must be configurable and personal information must not be hardcoded. |
| Q-009 Admin security | Require MFA, role-based permissions, session expiry, audit logs, and re-authentication for sensitive actions. Do not require fixed IP or VPN initially, but keep optional IP allowlisting configurable. |
| Q-010 Support | Initial support hours are 9:00 AM to 8:00 PM IST every day. Critical safety reports should be prioritized within one hour during support hours. Emergency contacts and support addresses must be environment configuration values. |
| Q-011 PG staff | Use one owner or PG-manager account per property at launch, with an optional displayed staff contact. Design the database so multiple staff accounts and permissions can be introduced later without migration problems. |
| Q-012 Mandatory listing fields | Use the category-specific mandatory fields from the SRS/product plan, excluding document-verification fields. Create a configurable required-field matrix for every property category. Do not hardcode rules exclusively in mobile UI; the backend must enforce them. |
| Q-013 Theme | Use a polished accessible light theme for public release. Keep the design system theme-ready, but full dark mode is not required. System dark-mode settings must not make screens unreadable. |
| Q-014 Platform versions | Initially target Android 10/API 29 and above and iOS 15 and above. If the selected current stable Expo SDK requires a higher minimum, follow the supported Expo minimum and document the change. As of the checked Expo SDK reference, latest SDK support may require iOS 16.4+, so this must be revalidated at implementation setup. |
| Q-015 Developer account | Use an individual developer-account assumption initially. Document how the application can later move to an organization account. Do not embed the developer's personal identity in application code. |
| Q-016 Public website | Include owner onboarding and wait-list forms. Submit forms to the application's own backend and display submissions in the admin panel. Include consent, rate limiting, and privacy disclosure. |
| Q-017 Analytics | Create a provider-independent analytics event interface. Use Firebase Analytics initially for privacy-safe product events and Sentry for crash/error monitoring. Do not enable advertising tracking, message-content tracking, exact-address tracking, document tracking, phone-number tracking, or sensitive personal-data tracking in analytics. |
| Q-018 Monthly production budget | Set initial infrastructure budget target to INR 5,000 per month. Generate alerts at 50%, 75%, 90%, and 100% of configured provider budgets. Add a configurable emergency spending ceiling and abuse controls for OTP, maps, and media. Do not silently disable critical services when a limit is reached. |
| Q-019 Videos | Use photo-only public listings initially, with a video-ready database and provider interface only if it does not expose hidden or unused upload functionality. Do not expose video upload in the first public release. This is an intentional product decision for cost, moderation, and weak-network performance. |
| Q-020 Moderation reasons and reports | Use the standardized listing decisions and report categories defined in the SRS and schema. "Other" requires moderator notes. |
| Q-021 Listing duplicate fingerprints | Listing duplicate protection must not store plain SHA-256 hashes of low-entropy address data. Use `LISTING_FINGERPRINT_PEPPER` with HMAC-SHA-256 and explicit domain separation for address, content, and unit fingerprints. Distinct units at the same property must remain eligible for separate publication while exact duplicates route to manual review. |

## Low-Friction Posting Decision

The first public release deliberately uses a phone-verified self-declaration model to reduce publisher friction and improve property supply. Posting should feel close to posting an advertisement on OLX while still enforcing platform policy, required-field validation, photograph validation, duplicate/spam/prohibited-content checks, reports, appeals, fraud signals, and audit logs.

Required declaration before posting:

> I declare that I am the property owner or an authorized PG manager. I do not charge brokerage, and the information provided is correct. I understand that false information may result in removal or account suspension.

Listing display trust signals:

- Self-declared owner or self-declared PG manager.
- Phone verified.
- Zero brokerage claimed.
- Availability last confirmed date.

Forbidden first-release public trust wording:

- Verified owner.
- Ownership verified.
- Property-control verified.
- Any similar wording that implies document-based ownership or authorization verification.

Low-risk listings may publish immediately after phone verification, backend required-field validation, photograph validation, duplicate and spam checks, and prohibited-content checks. Suspicious or high-risk listings may enter manual review.

## Standardized Listing Decision Reasons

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

## Standardized Report Categories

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

## Automated Risk Signals

- Repeated broker reports.
- Many unrelated properties or cities.
- Duplicate addresses, photographs, or descriptions.
- Brokerage, commission, or service-fee language.
- Phone numbers placed inside images.
- Multiple suspicious accounts from the same device.
- Advance-payment demands in chat.
- Frequent listing deletion and reposting.

Phase 3C implementation note: the current automated listing checks are deterministic backend rules only. They cover required-field completeness, guided-photo readiness, normalized duplicate signals, repeated submissions, prohibited/brokerage/contact/document-evidence text patterns, implausible numeric values, category/detail inconsistencies, and basic ready-photo metadata. They do not run AI moderation, OCR, computer vision, perceptual hashing, third-party moderation, ownership verification, or fabricated confidence/risk scores.

## Safety Warning

Show this warning on property details, chat, and visit screens:

> Never pay rent, deposit, token money or booking charges before inspecting the property and confirming the person's authority.

## Genuine Pre-Launch Actions

- Complete final brand, trademark, domain, app-store name, social handle, package identifier, email address, and website URL clearance.
- Obtain legal review of the retention policy, privacy notice, terms, grievance process, content policy, moderation policy, declaration wording, and deletion/export workflows before production.
- Appoint and configure a second backup moderator before public beta.
- Reconfirm current Expo SDK minimum supported OS versions and current Apple/Google submission requirements during implementation setup and before store submission.
- Configure real emergency contacts, support addresses, provider budget thresholds, and legal/grievance contact values per environment before beta.
- Reconfirm whether the developer account remains individual or moves to organization before store metadata and public identity are finalized.
