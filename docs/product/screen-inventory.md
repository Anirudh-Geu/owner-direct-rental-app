# Mobile and Admin Screen Inventory

Owner-Direct Rental Marketplace

The first public release uses a polished accessible light theme. Full dark mode is not required, but system dark-mode settings must not make any screen unreadable. Public listings are photo-only at launch; video support may exist only in database/provider interfaces for future releases. Property posting uses a phone-verified self-declaration model to reduce publisher friction and improve supply; mandatory document upload and document-based verification are not part of the first public release.

## 1. Mobile App

### 1.1 Entry and Onboarding

| Screen               | Purpose                             | Primary actions                    | Required states                               |
| -------------------- | ----------------------------------- | ---------------------------------- | --------------------------------------------- |
| Splash               | Load app config/version/session     | Continue, force update if required | Loading, maintenance, minimum-version block   |
| Language             | Select English or Hindi             | Choose language                    | Loading, validation                           |
| Permission education | Explain contextual permissions      | Continue, skip                     | Permission denied, manual alternatives        |
| City selection       | Select city manually or by location | Search city, use location          | Loading, denied location, inactive city       |
| Phone login          | Start OTP sign-in                   | Submit phone                       | Validation, resend/rate-limit, provider error |
| OTP verification     | Verify phone                        | Submit OTP, resend                 | Timer, invalid code, lockout                  |
| Role choice          | Pick seeker or owner/PG manager     | Continue                           | Loading, role change                          |
| Age declaration      | Confirm 18+ for contact/listing     | Confirm                            | Required, blocked until confirmed             |

### 1.2 Seeker Discovery

| Screen                | Purpose                    | Primary actions                          | Required states                          |
| --------------------- | -------------------------- | ---------------------------------------- | ---------------------------------------- |
| Explore tab           | Start or continue searches | Search, pick category, open recent/saved | Skeleton, offline recent, zero inventory |
| Location autocomplete | Search places              | Select state/city/locality/landmark      | Loading, no match                        |
| Category results      | List filtered properties   | Open property, favorite, filter          | Pagination, retry, empty                 |
| Filters sheet         | Narrow results             | Apply/clear filters                      | Validation, unsaved changes              |
| Sort sheet            | Choose sort                | Apply sort                               | Current selection                        |
| Map tab               | Explore clustered pins     | Search this area, open card, filter      | Map loading, location denied, no pins    |
| Saved tab             | Manage decisions           | Open favorites/saved searches/recent     | Empty states                             |
| Favorites             | Saved properties           | Open/remove/share                        | Removed listing, stale listing           |
| Saved searches        | Alert management           | Edit cadence, delete, run search         | Instant/daily/off, unsubscribe           |
| Recently viewed       | Return to viewed listings  | Open/clear                               | Empty                                    |
| Zero-results          | Capture demand             | Save search, broaden filters             | Honest no-match copy                     |

Phase 4 implementation note: mobile now includes an Explore route with search, city/rent/category/zero-brokerage filters, list/map segmented view, paginated cards, pull-to-refresh, loading/error/empty states, save-search action, and favorite toggles. The map view is currently provider-free and displays approximate map points as a scannable coordinate/location list; native clustered map rendering and Google Maps configuration remain deferred. Favorites and Saved searches screens are implemented for authenticated seekers. Saved-search alert cadence/delivery, recent-results offline cache, location autocomplete, owner profile depth, share/report/contact/chat/visit entry points, and native map clustering remain later work.

### 1.3 Seeker Decision

| Screen          | Purpose                             | Primary actions                                                                                 | Required states                                                       |
| --------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Property detail | Evaluate listing                    | Contact, chat, schedule, save, share, report                                                    | Loading, not found, suspended, offline cached, safety warning visible |
| Gallery         | Inspect listing photos              | Swipe, report media                                                                             | Progressive load, unavailable photo                                   |
| Cost breakdown  | Understand total cost               | Expand charges                                                                                  | Missing optional charges, validation display                          |
| Trust details   | Explain self-declared trust signals | View meanings for self-declared role, phone verified, zero brokerage claimed, availability date | No verified-owner or safety-guarantee wording                         |
| Owner profile   | Understand owner reliability        | Start contact/chat                                                                              | No ratings until eligible                                             |

Phase 4 implementation note: mobile listing detail now shows the ordered photo gallery, rent, safe public location, approximate coordinates, public details, amenities, zero-brokerage label, publisher type, and favorite/unfavorite. It intentionally does not show exact private address or contact information. Contact/chat/visit/report/share flows remain later phases.
| Share sheet | Share property | Native share | Link failure |
| Report listing/media | Submit issue | Choose category, attach optional photo/screenshot | Validation, success, rate-limit |

### 1.4 Interaction

| Screen            | Purpose                    | Primary actions                                      | Required states                                                   |
| ----------------- | -------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| Contact request   | Request controlled contact | Submit request                                       | Login required, 18+ required, duplicate pending                   |
| Conversation list | Manage conversations       | Open, mute, search                                   | Empty, unread, blocked                                            |
| Chat              | Message about listing      | Send text/quick question/media                       | Sending, failed retry, blocked, reported, safety warning visible  |
| Visit request     | Propose visit windows      | Submit request                                       | Date validation, visitor count validation, safety warning visible |
| Visit details     | Track visit                | Accept/propose/cancel/reschedule/complete            | Reminder state, location release state, safety warning visible    |
| Visit outcome     | Record result              | Unsuitable/considering/applied/moved in/safety issue | Required after complete                                           |
| Block/report user | Safety action              | Block, report                                        | Immediate prevention confirmation                                 |

Phase 6 implementation note: mobile property detail now exposes request-contact, chat, and schedule-visit entry points. Conversation list/detail, localized quick questions, message send/read, safety-warning display, and a seeker visit-request form are implemented. Owner visit-decision screens, push notification permission UX, report/block entry points from every mobile surface, and real-time Socket.IO updates remain later work.

### 1.5 Owner and PG Manager

| Screen                | Purpose                                         | Primary actions                                                                             | Required states                                                                                      |
| --------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Owner dashboard       | Overview inventory/leads/tasks                  | Add listing, renew, open leads                                                              | Empty, automated check, pending manual review, stale reminders                                       |
| Listings              | Manage listings                                 | Edit, pause, renew, mark rented, republish                                                  | Draft/automated check/pending manual review/live/reported/hidden/rejected/expired/suspended/occupied |
| Listing wizard step 1 | Select contract-supported category              | Choose flat, PG/hostel bed, shared room, independent room, studio/1RK, or independent house | Validation, role-gated entry                                                                         |
| Listing wizard step 2 | Enter private address and public location label | Save exact address, set public landmark/locality label                                      | Private-address explanation, autosave, version conflict                                              |
| Listing wizard step 3 | Enter rent and costs                            | Enter rent, deposit, maintenance, meal and utility charges                                  | Autosave, invalid amount, retry                                                                      |
| Listing wizard step 4 | Enter property details                          | Complete category-specific fields                                                           | Category-specific validation, autosave, conflict                                                     |
| Listing wizard step 5 | Add amenities and supported policies            | Select amenities, parking, family/bachelor preference, zero brokerage                       | Missing required policy, no unsupported discriminatory fields                                        |
| Listing wizard step 6 | Guided photos                                   | Select photo, upload, reorder, delete                                                       | Permission denied, upload progress, retry, media order conflict                                      |
| Listing wizard step 7 | Review, declaration, and submit                 | Accept declaration/terms, submit for automated check                                        | Missing fields/photos, double-submit prevention, live/manual-review/draft validation result          |
| Review status         | Track automated/manual moderation               | Respond to changes                                                                          | Automated check, pending manual review, changes requested, rejected, live                            |
| Unit/bed inventory    | Manage PG availability                          | Change bed count, duplicate type                                                            | Version conflict, stale due                                                                          |
| Leads                 | Manage seekers                                  | Open request/chat/visit                                                                     | New, unread, no-response risk                                                                        |
| Listing insights      | Basic performance                               | View views/favorites/contacts/visits                                                        | Loading, low data                                                                                    |

Phase 5 implementation note: mobile now includes an Owner dashboard entry for owner/PG-manager roles. The dashboard shows listing status counts, a leads metrics shell, operational actions for pause/renew/mark rented/republish, and basic PG/shared bed availability updates through version-checked API calls. Real contact/chat/visit lead inboxes, response-rate calculation, notifications, listing insights from real traffic, and advanced inventory management remain later phases.

Phase 6 implementation note: owner dashboard metrics now reflect real contact and visit records, and the mobile dashboard shows per-listing lead summaries with unread message counts and conversation entry. Response-rate calculation, visit decision screens, notification reminders, and ranking changes from owner metrics remain later work.

### 1.6 Account and Support

| Screen                | Purpose                     | Primary actions               | Required states               |
| --------------------- | --------------------------- | ----------------------------- | ----------------------------- |
| Profile               | Manage account              | Edit profile, switch role     | Loading                       |
| Language settings     | Change language             | Save                          | Text expansion safe           |
| Notification settings | Manage push/in-app controls | Toggle cadence/mute/marketing | Permission denied             |
| Privacy settings      | Manage privacy/data         | Export, delete, consent       | Confirmation required         |
| Blocked accounts      | Review blocks               | Unblock                       | Empty                         |
| Support               | Create/view tickets         | Submit ticket                 | Validation, attachment upload |
| Legal                 | Show legal pages            | Open pages                    | Offline unavailable           |
| Data export request   | Request data                | Submit                        | Reauthentication, pending     |
| Delete account        | Initiate deletion           | Confirm delete                | Reauth, retention explanation |

## 2. Admin Web

| Screen                  | Purpose                                          | Primary actions                                           | Required states                                                |
| ----------------------- | ------------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------- |
| Admin login/MFA         | Staff authentication                             | Sign in, complete MFA                                     | Locked, expired, unauthorized                                  |
| Overview dashboard      | Operational health                               | Filter by city/date                                       | Loading, empty, degraded provider                              |
| Review queues           | Prioritize moderation                            | Open item, assign                                         | SLA warnings                                                   |
| Listing review detail   | Decide listing                                   | Approve, request changes, reject, escalate, hide, suspend | Duplicate candidates, risk signals, declaration, audit history |
| User management list    | Find accounts                                    | Filter/search/open                                        | Suspended/deleted flags                                        |
| User detail             | Act on account                                   | Warn, suspend, ban, roles, view audit                     | Permission gated                                               |
| Reports queue           | Triage reports                                   | Assign, hide, restrict, close                             | Severity/SLA states                                            |
| Report detail           | Investigate target                               | Review context, decision, response template               | Minimum message context                                        |
| Conversation review     | Report-linked context                            | View allowed messages                                     | Redacted by default                                            |
| Appeals queue           | Second-review workflow                           | Uphold/overturn                                           | Due date                                                       |
| Location control        | Manage cities/landmarks/service zones            | Activate/deactivate, aliases, defaults                    | Validation, no app release                                     |
| Notification center     | Manage templates/campaigns                       | Edit localized templates, caps                            | Preview, delivery stats                                        |
| Support inbox           | Handle tickets                                   | Assign, reply, close                                      | SLA, internal notes                                            |
| Feature flags           | Control rollout                                  | Enable/disable, target, minimum version                   | Audit reason required                                          |
| Roles and staff         | Manage admin users                               | Assign roles                                              | MFA required                                                   |
| Audit log               | Immutable history                                | Filter/export authorized view                             | Append-only                                                    |
| Data requests           | Export/delete/correct workflows                  | Verify, process, close                                    | Legal timeline                                                 |
| Analytics dashboards    | Supply/demand/liquidity/trust/quality/cost       | Filter city/date                                          | Privacy-safe only                                              |
| System health           | Providers, queues, backups                       | Inspect status                                            | Alerts                                                         |
| Public form submissions | Review owner onboarding and wait-list interest   | Assign, contact, convert, dismiss                         | Consent present, rate-limit flags                              |
| Provider budgets        | Monitor OTP/maps/media/database/monitoring spend | Edit thresholds, emergency ceiling                        | 50/75/90/100% alerts                                           |
| Required-field matrices | Configure category-level required listing fields | Edit/activate matrix                                      | Backend validation preview                                     |

## 3. Public Website

| Screen                      | Purpose                                     | Primary actions                 | Required states                                                           |
| --------------------------- | ------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------- |
| Home/brand shell            | Establish configurable public brand         | Navigate to legal/support/forms | Config loading                                                            |
| Privacy Notice              | Explain data practices                      | Read, contact support           | Current version                                                           |
| Terms of Use                | Publish terms/content rules                 | Read                            | Current version                                                           |
| Community/Listing Standards | Explain allowed listings/content            | Read                            | Current version                                                           |
| Trust Explanation           | Explain self-declaration and safety signals | Read                            | No verified-owner, property-control-verified, or safety-guarantee wording |
| Safety Center               | Give rental safety guidance                 | Read/report                     | Emergency/support config                                                  |
| Account Deletion            | External deletion request                   | Submit request                  | Consent, validation, rate limit                                           |
| Grievance/Support           | Contact support/grievance channel           | Submit ticket                   | Validation, privacy disclosure                                            |
| Owner Onboarding            | Collect owner/PG interest                   | Submit form                     | Consent, validation, rate limit                                           |
| City Wait-list              | Collect seeker/market demand                | Submit form                     | Consent, validation, rate limit                                           |
