# M02.6 Phase 05 Admin Gym Booking Settings

## Scope and architecture

Bawantha at 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b. The pre-existing uncommitted backend work and staff documentation stayed in place. All five approved migration files matched the two existing SHA-256 manifests. No backend or credential changes.

Gym Management owns /admin/booking-rules next to Booking Pricing. The existing BrowserRouter, RequireAdminSession and AdminLayout handle protected routing, workspace selection, persistent login, sidebar and mobile navigation. The page follows the booking-pricing feature structure. React state lives in a viewmodel, pure validation and sparse changeset logic in a model, and network operations in a session.request adapter. The shared Dialog handles modal focus, dismissal and restoration. The page uses StatusPill, Lucide icons, native labeled inputs and the existing Admin tokens. No new framework, client-side permissions, persistent draft storage or production dependencies.

## Files under web-app

Modified

- src/admin/layout/adminMenu.js
- src/admin/routes.jsx
- tests/adminSession.browser.mjs (opt-in local fixture hook only)

Created

- src/admin/features/booking-rules/models/bookingRules.js
- src/admin/features/booking-rules/services/bookingRulesApi.js
- src/admin/features/booking-rules/viewmodels/useBookingRules.js
- src/admin/features/booking-rules/views/components/RuleFields.jsx
- src/admin/features/booking-rules/views/pages/BookingRulesPage.jsx
- src/admin/features/booking-rules/views/pages/bookingRules.css
- tests/bookingRules.test.js
- tests/fixtures/bookingRulesBrowser.mjs
- docs/booking-rules-phase-05.md
- Screenshots under artifacts/booking-rules listed below

## Interface and screenshots

These Chrome captures use synthetic data in local PostgreSQL. They are not a representation of the shared configuration.

| View | Coverage |
|---|---|
| [General Booking Rules](../artifacts/booking-rules/general.png) | Qualified server options, request policies versus workout-date interval, today-only and unlimited horizons |
| [Booking Durations](../artifacts/booking-rules/durations.png) | UUIDs retained, add supported minutes, active flag, last-active protection, display order. Generated labels stay read-only by owner decision. |
| [Operating Hours](../artifacts/booking-rules/hours.png) | Closed days, multiple ranges, copy to selected weekdays, same-day validation and 24:00 ends |
| [Cleaning Management](../artifacts/booking-rules/cleaning.png) | Buffer, recurring weekday windows, activation and overlap checks |
| [Schedule Exceptions](../artifacts/booking-rules/exceptions.png) | Future closures, special hours, reasons, removal and historical read-only rows |
| [Impact review](../artifacts/booking-rules/conflict.png) | Aggregate conflict preview and manual date choice |
| [Scheduled Changes](../artifacts/booking-rules/scheduled.png) | Details, local replacement editing, cancellation preview, dependency notice |
| [Configuration History](../artifacts/booking-rules/history.png) | Read-only events, actor when available, status, effective and recording times, pagination |
| [Before migration](../artifacts/booking-rules/not-ready.png) | Unavailable state without fabricated settings |
| [Phone](../artifacts/booking-rules/general-390.png) and [tablet](../artifacts/booking-rules/general-768.png) | General settings and review controls at 390 and 768 pixels |

## API matrix

All suffixes use /api/admin/booking-rules through the existing authenticated transport. Refresh uses an entirely new read. Revision tokens stay decimal strings. The shared transport exposes status and error kind but strips business error bodies. The portal conservatively requires refresh and review for 409 responses and uses neutral availability language for 503 responses.

| Endpoint | Use |
|---|---|
| GET / | Current configuration, option qualification, readiness, server-local date |
| GET /effective | Load the schedule for the selected scheduled amendment |
| GET /durations | Check duration catalogue revision alongside current settings |
| GET /exceptions | Check exception catalogue revision. The full map is in current configuration. |
| GET /scheduled | Upcoming changes and dependency count |
| GET /scheduled/:id | Scheduled chain details |
| GET /history | Paginated immutable event list |
| GET /history/:id | Individual event details |
| POST /preview | Atomic publish, replacement and cancellation previews in the browser |
| POST /publish | Request shape tested with a fake transport only |
| PATCH /scheduled/:id | Full replacement contract tested with a fake transport only |
| POST /scheduled/:id/cancel | Cancellation contract tested with a fake transport only |

The editor keeps its draft in memory. Edits invalidate previews. A single request UUID is retained across preview retries unless the draft changes. The review shows field changes and existing booking conflict groups. Suggested dates are advisory. Scheduled replacement retains the original amendment and merges edited fields. History cannot be deleted or rolled back. Session expiry takes precedence over keeping a draft. The release does not offer any operational commit path, even if a future server is enabled.

## Evidence

- Before implementation the original 317 tests passed, including the isolated booking enforcement scenario. The two publication barriers were verified in code and PostgreSQL.
- The focused Web run passed 109 tests. The separate backend Admin and authentication run passed 41. These selections overlap the original baseline. Do not add the counts.
- The broader Web run passed 151 of 153. The two failures in websiteContentIntegration.test.js expect Café marketing content when rendering CafePage. The unchanged HEAD implementation redirects to /cafe-order and yields empty static markup. The Customer Web implementation and its tests were preserved.
- ESLint passed for the new feature, route, menu, adapter tests and fixture. The Vite production build passed with a large-bundle warning.
- The opt-in browser fixture uses the existing Chrome DevTools harness and Vite with environment loading disabled. It uses a disposable local staff session database, an independent disposable booking database and the existing authenticated Express router. It checks loopback and database identity before installation, verifies migration hashes and seeds synthetic revisions only in that database. The insert guard is restored after seeding. The browser sends only reads and POST /preview. Network failure is deliberately simulated by the local middleware.
- Persistent browser session checks exercise login, session recovery and revocation. Frontend unit tests exercise error mapping and command serialization. Browser tests exercise draft discard, effective dates, conflict and cancellation previews, scheduled edits, history pagination, stale revision, session handling and network failure at 320, 390, 768, 1024 and 1440 pixels. Width checks and keyboard focus checks are scoped functional checks, not a full screen-reader audit.

## Remaining gates

The expanded browser run passed with 35 requests observed by the booking-rules fixture, including an anonymous history request rejected with 401. It verified the three disabled high-risk options, a navigation-away prompt, invalid period feedback and a conflict on 2091-01-01. The API suggested 2091-01-02 and the selected date remained 2091-01-01. Both disposable databases and the Chrome profile completed fixture teardown.

Phase 05 is locally qualified for the covered scenarios, subject to project owner review. The two unrelated Café assertions remain open.

No production activation, publication, role provisioning, Neon migration, A12, operational baseline, historical backfill, legacy group reconciliation, real financial processing or change to the thirteen pending PayHere records. The five guarded Neon suites, restricted runtime roles, M03 review, Admin calendar and reporting parity, Customer Mobile and Web compatibility, representative performance, high-risk options and separate owner approval remain outstanding. The five-minute grid, three-minute solo hold and zero-minute buffer remain unavailable.

Phase 06 recommendation for separate approval is consumer compatibility and performance qualification, including calendar parity and client handling of issued commitments. Keep operational cutover separate.
