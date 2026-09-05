# Final Monorepo Architecture

Owner-Direct Rental Marketplace

## 1. Architecture Goals

The monorepo shall support a production Android/iOS app, admin console, public compliance website, Node/Express API, real-time chat, background jobs, shared TypeScript contracts, shared validation, and automated quality gates. It must keep product milestones private until the complete public release scope is ready.

"OwnerDirect" is the temporary internal codename only. Brand name, package identifiers, domains, email addresses, support contacts, emergency contacts, and public URLs must be environment/configuration values.

## 2. Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Mobile | React Native, Expo, TypeScript, Expo Router | Android/iOS app, role switch, camera/media, maps, push, secure storage |
| Admin web | React, Vite, TypeScript | Moderation, reports, appeals, support, analytics, configuration |
| Public web | React/Vite or static-rendered React | Required legal, support, deletion, safety, owner onboarding, and wait-list pages |
| API | Node.js, Express, TypeScript | REST business rules, RBAC, DTO shaping, integrations |
| Realtime | Socket.IO | Chat, typing, read/unread, lead updates; Redis adapter when scaled |
| Jobs | Node.js workers with BullMQ or provider scheduler | Reminders, expiry, saved-search alerts, retention, notifications |
| Database | MongoDB Atlas, Mongoose | Geospatial search, users, listings, conversations, audit |
| Cache/queue | Redis when needed | Rate limits, queues, Socket.IO adapter, popular config/location cache |
| Media | Cloudinary behind provider interface | Signed listing photo upload, transformations, CDN, EXIF removal, report/support attachments |
| Auth/push | Firebase Auth and FCM behind provider interfaces | Phone OTP identity and push delivery |
| Maps | Google Maps Platform behind provider interface | Places, geocoding, maps, directions, quotas, caching, usage alerts |
| Analytics/observability | Firebase Analytics, Sentry, structured logs, uptime checks | Privacy-safe product events, crash/error tracing, release health, alerts |
| Delivery | GitHub Actions, Expo EAS | Lint/test/build, preview channels, signed store binaries |

## 3. Repository Layout

```text
rental-marketplace/
  AGENTS.md
  README.md
  package.json
  pnpm-workspace.yaml
  turbo.json
  tsconfig.base.json
  eslint.config.js
  prettier.config.js
  .editorconfig
  .env.example
  .github/
    workflows/
      ci.yml
      mobile-preview.yml
      admin-preview.yml
      api-deploy.yml
    ISSUE_TEMPLATE/
    pull_request_template.md
  apps/
    mobile/
      app/
        (entry)/
        (seeker)/
        (owner)/
        (modals)/
      src/
        components/
        features/
        hooks/
        navigation/
        services/
        stores/
        theme/
        i18n/
        test/
      assets/
      app.config.ts
      eas.json
      package.json
    admin/
      src/
        app/
        components/
        features/
        routes/
        services/
        test/
      index.html
      vite.config.ts
      package.json
    public-web/
      src/
        pages/
        components/
        forms/
        content/
      vite.config.ts
      package.json
    api/
      src/
        app.ts
        server.ts
        config/
        modules/
          auth/
          users/
          locations/
          properties/
          units/
          media/
          provider-budgets/
          discovery/
          saved-searches/
          conversations/
          visits/
          notifications/
          trust/
          declarations/
          reports/
          support/
          admin/
          analytics/
          privacy/
          public-forms/
        middleware/
        realtime/
        integrations/
        jobs/
        db/
        test/
      package.json
    workers/
      src/
        queues/
        processors/
        schedules/
        test/
      package.json
  packages/
    api-contracts/
      src/
        dto/
        errors/
        events/
        schemas/
        permissions/
    domain/
      src/
        constants/
        state-machines/
        scoring/
        pricing/
        retention/
        required-fields/
        providers/
    ui/
      src/
        mobile/
        web/
        icons/
    config/
      src/
        env/
        eslint/
        jest/
        tsup/
    i18n/
      src/
        en.json
        hi.json
    test-utils/
      src/
        factories/
        fixtures/
        auth/
  infra/
    docker-compose.yml
    mongo/
      indexes/
      seed/
    scripts/
      backup-restore.md
      incident-runbook.md
      retention-runbook.md
      budget-alerts.md
  docs/
    requirements/
    architecture/
    product/
    backlog/
    operations/
    legal/
```

## 4. Package Responsibilities

| Package/app | Responsibility |
| --- | --- |
| `apps/mobile` | User-facing seeker and owner app. Contains UI only, no trusted business rules. |
| `apps/admin` | Admin console for staff workflows. Uses admin DTOs and RBAC gates. |
| `apps/public-web` | Public pages for store compliance, deletion, privacy, support, safety, owner onboarding, and city wait-list. |
| `apps/api` | REST API, Socket.IO gateway, business rules, integration adapters, audit, authorization, DTO shaping. |
| `apps/workers` | Queue processors and scheduled jobs. No public HTTP surface. |
| `packages/api-contracts` | Shared request/response DTOs, Zod schemas, event schemas, error codes. |
| `packages/domain` | Pure domain functions: pricing, ranking, state machines, permissions, retention constants, provider interfaces, required-field matrices. |
| `packages/ui` | Shared visual primitives where cross-platform sharing is practical. |
| `packages/i18n` | English/Hindi translation files and key validation. |
| `packages/test-utils` | Test factories, fixtures, provider token helpers, Mongo cleanup utilities. |

## 5. Runtime Environments

| Environment | Purpose | Data rule |
| --- | --- | --- |
| Local | Developer testing | Synthetic data only |
| Dev | Shared integration | Synthetic data only |
| Staging | Release candidate, load/security, store review rehearsal | Seeded beta data only unless explicitly approved |
| Production | Public release | Real users and real listings only |

No production release may use mock services for implemented features. Local/dev may use controlled fakes only when tests clearly label them.

Initial platform targets are Android 10/API 29 and above and iOS 15 and above. If the selected current stable Expo SDK requires a higher minimum, the project shall follow the Expo-supported minimum and document the change before implementation proceeds. During this decision update, Expo's current SDK reference was checked and the latest listed SDKs may require iOS 16.4+, so this remains a pre-implementation verification action.

## 6. Request Flow

1. Mobile/admin signs in through the OTP provider abstraction, initially Firebase Authentication phone OTP.
2. Client sends the resulting token to `/api/v1/session` or as `Authorization: Bearer <token>`.
3. API verifies the token through the configured auth provider, then loads user, roles, status, consents, and permissions.
4. API validates request schema, applies RBAC and object-level checks, executes domain rules, persists changes, and records audit/events.
5. Listing submission records the required self-declaration, then enters automated checks for required fields, photos, duplicate/spam risk, brokerage language, prohibited content, and publisher risk signals.
6. Low-risk listings publish immediately; suspicious or high-risk listings enter manual review.
7. Media uploads use API-issued signed upload parameters through the configured media provider, initially Cloudinary; API records listing photo and report/support attachment metadata and moderation state.
8. Map, place, geocoding, and direction requests go through the configured map provider, initially Google Maps Platform, with quotas, caching, and usage alerts.
9. Socket.IO authenticates with the same token and authorizes each room against conversation/listing membership.
10. Workers process automated checks, reminders, expiry, saved-search alerts, retention, notification retries, provider budget alerts, and privacy-safe analytics rollups.

## 7. Provider Interfaces

| Interface | Initial provider | Replacement requirement |
| --- | --- | --- |
| `OtpProvider` | Firebase Authentication phone OTP | Add another India-compliant provider without substantial mobile-app changes. |
| `MapProvider` | Google Maps Platform | Keep Places, geocoding, directions, quotas, cache keys, and billing events behind API/provider methods. |
| `MediaProvider` | Cloudinary | Signed listing photo uploads, transformations, EXIF removal, moderation, report/support attachments, and deletion must be interface-backed. |
| `AnalyticsProvider` | Firebase Analytics | Product events must use privacy-safe shared schemas and never require advertising tracking. |
| `CrashReporter` | Sentry | Error/crash reporting must scrub sensitive fields before sending. |

## 8. Launch Configuration

Initial active launch city is Dehradun. Seed service-area configuration shall include:

1. Clement Town and Graphic Era University area.
2. Prem Nagar, Nanda Ki Chowki and UPES area.
3. Sudhowala and Chakrata Road student area.
4. Mussoorie Diversion Road and DIT University area.
5. Ballupur and Kaulagarh area.

Admin location controls must still support adding and managing all Indian states, cities, localities, colleges, landmarks, aliases, and service areas without an app release.

## 9. Budget and Operations Configuration

Initial production infrastructure target is INR 5,000 per month. Provider budgets shall be configurable per environment, with alerts at 50%, 75%, 90%, and 100%, plus a configurable emergency spending ceiling. Critical services must not silently disable when a limit is reached; the system must alert operators and apply abuse controls where appropriate.

Support hours are 9:00 AM to 8:00 PM IST every day. Emergency contacts, support addresses, moderator identities, legal/grievance contacts, and escalation routes must be configuration values.

## 10. Publishing and Trust Model

The first public release deliberately uses a phone-verified self-declaration model to reduce publisher friction and improve property supply. Posting should feel close to posting an advertisement on OLX.

Required listing checks before immediate publish:

- Phone OTP verification.
- Backend required-field validation.
- Guided photograph validation.
- Duplicate and spam checks.
- Prohibited-content checks.
- Risk-signal checks for broker behavior, many unrelated cities/properties, duplicate addresses/photos/descriptions, brokerage language, phone numbers inside images, suspicious device/account graph, advance-payment demands, and frequent deletion/reposting.

No first-release app or admin workflow may include mandatory or hidden ownership, identity, property-control, Aadhaar, registry, bill, tax receipt, lease, management, or authorization document upload. Suspicious listings use manual review, reports, appeals, account restrictions, and audit logs rather than document-verification queues.

## 11. Quality Gates

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and contract tests pass before merge.
- API integration tests cover auth, RBAC, ownership, validation, status transitions, search indexes, pagination, rate limits, and idempotency.
- Mobile component tests cover forms, filters, cards, loading/error/empty states, localization, and accessibility labels.
- End-to-end tests cover guest search, sign-in, list/approve/search, chat, visit, block/report, and delete account.
- Security tests cover token tampering, IDOR, upload abuse, NoSQL injection, OTP abuse, and admin privilege escalation.
- Release candidates run load, backup restore, provider outage, queue retry, moderation SLA, export/deletion, and incident drills.
