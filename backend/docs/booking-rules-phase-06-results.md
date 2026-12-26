# FitPod M02.6 Phase 06 local qualification

## Decision and scope

Local implementation and selected integrated scenarios are ready for owner review. Operational acceptance is withheld. No Phase 07 work started. Publication and activation remain prohibited. The isolated fixtures create and stop their own clusters, check identity before loading synthetic data and use synthetic actors. No shared database, payment provider, deployed process, migration file, credential, public website, Jira or Git history was changed.

At the original baseline, branch Bawantha was at 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b. The incoming tree already contained Phases 01–05 and a staff preparation document. The interrupted run left 41 modified and 78 untracked entries including screenshots. Nothing was staged. Recovery parsed 70 changed JS/JSX files. Two residual staff PID files pointed to absent PIDs. Older stopped directories and unrelated services were left alone. All five normalized migration SHA-256 values matched the two manifests. The application exports publicationEnabled false and the independent BEFORE INSERT trigger booking_publication_disabled raises SQLSTATE 42501. No high-risk qualification flag changed.

[Pre-implementation consumer audit](booking-rules-phase-06-audit.md) and [measurements](booking-rules-phase-06-benchmark.json) accompany this report. The prior 317 baseline, 109 focused Web and 41 authentication/Admin selections each passed before changes. They overlap. Phase 05 passed 35 browser checks and the shared Chrome suite at 320, 390, 768, 1024 and 1440 px. Two known M04 website-content assertions around Café routing remain separate.

## Customer API compatibility

| Surface | Behavior | Enforcement |
|---|---|---|
| GET /api/bookings/durations | Original data array retained. includeOptions=1 adds sibling options. Date omitted means server Colombo today. Valid out-of-period requests return allowed false and an empty array. | Database clock, civil day, inclusive lastDate, nullable maxAdvanceBookingDays, interval, opaque selectionKey. Invalid dates fail. No revision history. |
| GET /api/bookings/availability | Existing response plus serverNow and selectionKey. Each duration must agree with the dated decision. | Same resolver and pricing engine. The client displays only returned selectable slots. Missing activated data cannot fall back to legacy. |
| Solo and shared creation | Optional selectionKey for older clients. Updated clients send the original choice. | Checked with the locked snapshot before issue. A stale key yields conflict. Date and active-duration validation can reject earlier. The key grants no authority. Group replay keeps the original request key. |
| Existing reservations, history and cancellation | Raw revision, decision timestamp and raw cancellation snapshot are filtered from customer responses. Public expiry, occupancy, server time, cancellation preview and original duration remain. | Existing workflow owns deadlines, settlement and refunds. A recovered hold never gains time from a later setting. |
| Admin calendar | Existing M02 HTTP shape and filters. One approved read-only module export, calendarSchedule. | Repeatable-read snapshot, per-day projections, existing availability engine, issued occupancy. The first known day supplies range summary metadata. Day slots and overlays determine the actual display. |

## Implementation and evidence

- 06.1 covered customer, Admin and shared dependencies before edits. Calendar code lives in booking-reporting. Only M02 calendar reads were changed. The owner explicitly approved the read-only export. M06 analytics, export and consolidated reporting contracts remain untouched.
- 06.2 passed 155 focused service tests and disposable PostgreSQL enforcement. Legacy reads use existing settings with unlimited horizon. Versioned choices carry no Admin history. A changed decision, including an intervening publication, can conservatively require reselection.
- 06.3 uses dated identities in the Expo provider, calendar limits, start/end wheels, group recheck and solo hold creation. Existing undated helper behavior is isolated from live options. Mobile history and confirmation use issued data. The persisted solo and group clocks remain in their existing flows. Paid cancellation displays the booking deadline in Colombo time. Initial Mobile selection tests passed 59. Existing group fixtures without either key still work.
- 06.4 uses server-day limits in both Web planners and the reservation calendar. The home planner suggests a time for checking. The reservation page requires a valid returned start and duration. The review and recovery flows use the original hold and prevent duplicate submits. An unavailable session loses its selection. No replacement POST is made. The booking page uses the existing cancellation countdown.
- 06.5 passed 56 focused tests and the expanded real database suite. Wednesday 2090-03-01 changed to 08:00–15:00 with a recurring 09:00–10:00 cleaning window, 30-minute grid, 45-minute option and 10-minute changeover. The next day was closed and a dated holiday had no slots. The booking remained in the calendar after the horizon narrowed. Before the baseline, display of historical events does not invent a schedule. Legacy commitments without snapshots remain an operational transition dependency.
- 06.6 resumed after a failed synthetic cleanup. The fixture now removes its own synthetic price breakdowns before deleting the associated benchmark holds. The corrected run finished and stopped its own cluster.
- 06.7 recovery selections passed independently with 70 backend, 16 Web and 59 Mobile tests. No test counts in this report are additive.

## Cross-platform consistency

Each row describes the implemented path. A rendered check covers the indicated scenario only. The table does not certify every combination.

| Setting | Admin editor | Resolver timing | Availability | Creation | Mobile | Web | Calendar | Issued preservation | Scheduled and stale handling |
|---|---|---|---|---|---|---|---|---|---|
| Duration | ID, minutes, order, active, generated label | Workout day | Active IDs | Checks ID | Dated wheels | Dated lengths | Per-day slots | Original span | Future 45 replaces 60, obsolete key refused |
| Hours | Weekly periods | Workout day | Within periods | Checks start/end | Server starts | Server starts | Day hours | Stored times | Future reduced hours, reselect |
| Closed weekday | Empty periods | Workout day | No slots | No valid start | Empty | Empty | Closed | Events retained | Future closure, refresh |
| Cleaning buffer | Qualified minutes | Workout day | Issued ends and new buffer | Stores occupancy | Cleaning end | Timeline | Issued buffer | occupied_until | Mixed historical values, revalidate |
| Recurring cleaning | Active windows | Workout day | Excludes overlap | Rechecks overlap | Filtered | Filtered | Window overlay | Original end | Scheduled windows, refresh |
| Exceptions | Date and reason | Workout day | Closure or new period | Same engine | Filtered | Filtered | Reason and hours | Events retained | Holiday tested, refresh |
| Interval | Qualified 10/15/30 | Workout day | Server grid | Grid check | Returned times | Returned times | Per-day starts | Stored start | 30-minute scheduled, mixed decisions refused |
| Solo hold | Qualified minutes | Request time | No new expiry | Persists expiry | Continue and resume | Reload and timer | Live holds | Original expiry | New decisions only, no extension |
| Group deadline | Shared minutes | Request time | Quote validation | Two-round workflow | Viewer deadline | Viewer deadline | Hold visibility | Original shared deadline | Replay returns original booking |
| Paid cancellation | Window minutes | Request time | Not a slot filter | Stores entitlement | Preview and timer | Preview and timer | No policy override | Original pass issuance | Server rechecks on cancellation |
| Advance period | Unlimited or 0–365 | Request time | Dated limit | Same locked limit | Calendar bounds | Calendar bounds | Events beyond limit | Keeps existing bookings | Reduction and today-only tested |
| Clock and decision | Restricted history | DB instant and Colombo date | Key and serverNow | Locked recheck | Compares fan-out | Compares fan-out | Consistent range | Existing evidence | Midnight changes day and key |

## Database states and UI evidence

Real PostgreSQL backed the booking services behind a loopback test adapter. The browser ran the React application with synthetic login and recovery responses. The Mobile harness loaded the real provider through Babel with controlled hooks and a fetch adapter. This isolates UI behavior from production auth and payment. The Admin Calendar was exercised separately through the real repository and service.

| State | Chrome navigation to assertion, ms | Mobile provider through slot selection, ms | Result |
|---|---:|---:|---|
| Pre-migration | 2834 | 539 | 60-minute legacy choice |
| Additive | 1504 | 553 | Same authorized legacy read |
| Transition | 1321 | 903 | No premature switch |
| Qualified | 1453 | 835 | 45-minute option, 30-minute grid |
| Today only | 1215 | Blocked | Removed out-of-period choice |
| Invalid active revision | 890 | Blocked | No fabricated choices |

These are single observations, including harness work. The separate browser fixture checked 390, 768 and 1440 px with cumulative layout shift 0.00418, 0.00056 and 0.00125 respectively. The phone and desktop runs exercised interruption, refresh, stale conflict, explicit reselection, duplicate clicks, recovery, expiry, navigation and session loss. The tablet run covered selection and layout. Screenshots include [scheduled Web](../../web-app/artifacts/phase06/dev-cold-390/scheduled.jpg), [today only](../../web-app/artifacts/phase06/dev-cold-390/today-only.jpg), [invalid](../../web-app/artifacts/phase06/dev-cold-390/invalid.jpg), [hold](../../web-app/artifacts/phase06/dev-cold-390/hold.jpg), [tablet](../../web-app/artifacts/phase06/dev-cold-768/page.jpg) and [desktop](../../web-app/artifacts/phase06/dev-cold-1440/page.jpg).

## Performance evidence

Windows 11 Pro, i5-13420H, 12 logical CPUs, 8.30 GB physical memory, Node 22.16.0, PostgreSQL 18.3. Verified disposable loopback cluster. One pod, three synthetic profiles, 1,095 existing pending reservations, 11 durations from 30 through 180 in 15-minute steps, two daily periods, seven cleaning windows, a shortened day, one pricing rule, a baseline and two future revisions. The same pod, dates, durations and reservation spans were used in both modes. Legacy uses a single global buffer per run. Version-aware rows alternate 10 and 20 minutes of original occupancy. The versions therefore represent equivalent demand with different occupancy semantics. Grid and new buffer pairs were 10/10, 15/15 and 30/20 minutes.

Four dedicated database connections ran batches of four actual service calls. Each grid warmed up with 12 availability calls and measured 44. Solo creation warmed up with four and measured 24 on distinct dates on one pod. Legacy ran first. Query counts include transaction controls and exclude setup. Latencies are nearest-rank milliseconds. Loop is p99 delay in ms sampled at 10 ms resolution. RSS is end-of-case Node process memory in decimal MB. Before and after bytes and elapsed times are in the JSON. All measured cases had zero request failures.

| Path | Grid | Median | p95 | p99 | SQL calls per request | Loop | RSS |
|---|---:|---:|---:|---:|---:|---:|---:|
| Legacy availability | 10 | 730.32 | 1436.05 | 1684.18 | 11 | 1682.96 | 146 |
| Versioned availability | 10 | 931.76 | 1878.99 | 2267.17 | 11 | 1841.30 | 403 |
| Legacy availability | 15 | 335.61 | 942.19 | 1185.72 | 11 | 749.73 | 191 |
| Versioned availability | 15 | 344.88 | 874.97 | 1011.76 | 11 | 696.78 | 311 |
| Legacy availability | 30 | 249.85 | 515.12 | 623.11 | 11 | 318.24 | 217 |
| Versioned availability | 30 | 249.15 | 473.27 | 513.88 | 11 | 353.89 | 398 |
| Legacy creation | 30 | 361.02 | 662.61 | 697.50 | 20 | 180.49 | 241 |
| Versioned creation | 30 | 337.57 | 632.19 | 775.15 | 23 | 186.78 | 302 |

The 10-minute p95 rose about 31%. The other grids had lower observed p95. Tail estimates are sensitive to one slow request and RSS includes previous runs. The measured event-loop delays and per-duration request fan-out warrant profiling. The PostgreSQL client also warned about overlapping queries on one client in legacy reads. No pricing optimization or index change was applied. For owner review, use the paired legacy p95 values as provisional regression review lines and zero unexpected errors as the correctness target. Repeat with randomized order, reset processes, more samples, larger multi-pod workloads and realistic network delays before agreeing on release limits. These measurements cannot establish production capacity.

## Final checks and unqualified scenarios

The final backend selection passed 173 tests including response projection, day rollover at 18:30 UTC, option bounds, group replay, cancellation, wallet, hold, calendar and pricing checks. Web passed 110 focused tests, changed-file lint and Vite build. Mobile passed 86 package tests and local source checks covering 138 files and 619 references. Mobile provider timing includes Babel-rendered hooks and loopback requests. It cannot establish native render performance.

The isolated Android 37 profile FitPod06 booted using the local Pixel 7 configuration. Metro successfully bundled 3,744 modules for the isolated read-only booking screen. The first APK install failed with a package service broken pipe. A device-local copy succeeded but retrying installation encountered unavailable system services and a timeout. The emulator logged Android watchdog and application non-response events. No app screen, Android timing, resume or payment path was verified on device. The temporary emulator and Metro session were stopped. The independent temporary profile and earlier residual directories were retained. No physical device was attached.

The final enforcement test passed on disposable PostgreSQL 18.3. Two independent Node launches each verified the same cluster identity, opened a fresh restricted connection and read the same selection key, occupied end and expiry. This qualified service-process reinitialization. The running application server and database were not restarted. The independent Admin PostgreSQL suite passed 24 tests. All nine synthetic PayHere settlement tests passed. The mock 390 px Chrome group suite passed with zero observed layout shift and captured [selection](../../web-app/artifacts/phase06-group/dev-cold-390/selection.jpg), [uncertain response](../../web-app/artifacts/phase06-group/dev-cold-390/uncertain.jpg) and [settlement](../../web-app/artifacts/phase06-group/dev-cold-390/settled.jpg). The final phone-width solo browser check passed again.

The database tests include concurrent hold attempts, authoritative issue, stored hold and occupancy deltas, two-round group settlement and exact replay, cancellation entitlement, wallet behavior and synthetic provider paths. A 60-minute session retained a 20-minute issued buffer and six-minute hold. A later 45-minute session kept its own 10-minute buffer when the advance period shrank. Group settlement ran concurrently with a deadline and horizon change. A repeated request returned the same group booking. Existing paid cancellation uses original confirmation evidence. No active reservation timer was added to completed confirmation.

The test database restricts the session and verifies its markers. Its authority cannot establish shared role provisioning. Fixtures use local changes only and publication remains blocked outside isolated qualification. Unsupported five-minute availability, three-minute holds and zero cleaning remain disabled. No new migration or pricing calculation was introduced. The two existing Café regressions, guarded Neon suites and website copy remain outside this phase.

Remaining work for a separately approved Phase 07 includes device testing on a healthy emulator and physical device, full authenticated browser-to-backend restart and interrupted-payment replay, lifecycle and expiry testing across real midnight, mixed-buffer calendar visual review, and representative production-like load with pool saturation. Review the 10-minute performance difference before any pricing or index work. Owner coordination is still required for the restricted runtime role, A12 transition, operational baseline, legacy group reconciliation, M03 review of thirteen pending PayHere records, five guarded Neon suites, M06 compatibility, public website and M04 Café coordination, high-risk options and separate activation and publication decisions. This is scenario coverage only. A complete cross-product of policy, lifecycle, device, failure and schedule states has not been qualified.


## Exact Phase 06 inventory

Paths are relative to the repository root. Classification is relative to the incoming Phase 05 working tree. Earlier phase files can still appear untracked in Git.

### Modified (38)

- `backend/src/modules/booking-reporting/repositories/adminBookingCalendarQuery.js`
- `backend/src/modules/booking-reporting/repositories/adminBookingRepository.js`
- `backend/src/modules/booking-reporting/services/adminBookingCalendarService.js`
- `backend/src/modules/booking/controllers/bookingController.js`
- `backend/src/modules/booking/controllers/groupBookingController.js`
- `backend/src/modules/booking/index.js`
- `backend/src/modules/booking/repositories/bookingRepository.js`
- `backend/src/modules/booking/repositories/bookingSchedule.js`
- `backend/src/modules/booking/services/bookingConfigurationResolver.js`
- `backend/src/modules/booking/services/bookingService.js`
- `backend/src/modules/booking/services/groupBookingService.js`
- `backend/tests/bookingEnforcement.postgres.test.js`
- `customer-mobile/metro.config.js`
- `customer-mobile/src/services/bookingHoldService.js`
- `customer-mobile/src/viewmodels/bookingTimeOptions.js`
- `customer-mobile/src/viewmodels/useBookingFlow.js`
- `customer-mobile/src/viewmodels/useBookingViewModel.js`
- `customer-mobile/src/viewmodels/useGroupInvitationViewModel.js`
- `customer-mobile/src/views/components/BookingTimeSelector.js`
- `customer-mobile/src/views/components/CustomCalendar.js`
- `customer-mobile/src/views/components/PaidBookingCancellation.js`
- `customer-mobile/src/views/components/StealthTimePicker.js`
- `customer-mobile/src/views/screens/BookingScreen.js`
- `customer-mobile/src/views/screens/HomeScreen.js`
- `web-app/src/customer/features/bookings/views/BookingDetails.jsx`
- `web-app/src/customer/features/group-booking/models/group.js`
- `web-app/src/customer/features/home/services/homeService.js`
- `web-app/src/customer/features/home/viewmodels/useCustomerHome.js`
- `web-app/src/customer/features/home/views/pages/CustomerHome.jsx`
- `web-app/src/customer/features/home/views/pages/CustomerHomeMobile.jsx`
- `web-app/src/customer/features/home/views/pages/PhoneDate.jsx`
- `web-app/src/customer/features/new-booking/models/availability.js`
- `web-app/src/customer/features/new-booking/services/reservationService.js`
- `web-app/src/customer/features/new-booking/viewmodels/useNewBooking.js`
- `web-app/src/customer/features/new-booking/views/NewBooking.jsx`
- `web-app/tests/customerLayout.browser.mjs`
- `web-app/tests/fixtures/newBooking.mjs`
- `web-app/tests/newBooking.test.js`

### Created (11)

- `backend/docs/booking-rules-phase-06-audit.md`
- `backend/docs/booking-rules-phase-06-benchmark.json`
- `backend/docs/booking-rules-phase-06-results.md`
- `backend/src/modules/booking/services/customerOptions.js`
- `backend/tests/bookingConsumer.benchmark.js`
- `backend/tests/customerBookingOptions.test.js`
- `backend/tests/fixtures/bookingRestartRead.js`
- `customer-mobile/scripts/bookingOptionsEntry.js`
- `customer-mobile/tests/datedOptions.test.js`
- `customer-mobile/tests/helpers/renderBookingOptions.js`
- `web-app/tests/fixtures/datedBooking.mjs`

### Generated browser evidence (50)

- `web-app/artifacts/phase06-group/dev-cold-390/accept.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/cancelled.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/confirmation.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/consent.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/denied.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/expired.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/failure.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/group.film.json`
- `web-app/artifacts/phase06-group/dev-cold-390/group.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/group.json`
- `web-app/artifacts/phase06-group/dev-cold-390/group.trace.json.gz`
- `web-app/artifacts/phase06-group/dev-cold-390/incoming.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/invite.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/landscape.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/new-share.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/organizer.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/outgoing.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/processing.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/remove.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/review.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/revised.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/selection.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/settled.jpg`
- `web-app/artifacts/phase06-group/dev-cold-390/uncertain.jpg`
- `web-app/artifacts/phase06/dev-cold-1440/hold.jpg`
- `web-app/artifacts/phase06/dev-cold-1440/new.film.json`
- `web-app/artifacts/phase06/dev-cold-1440/new.jpg`
- `web-app/artifacts/phase06/dev-cold-1440/new.json`
- `web-app/artifacts/phase06/dev-cold-1440/new.trace.json.gz`
- `web-app/artifacts/phase06/dev-cold-1440/page.jpg`
- `web-app/artifacts/phase06/dev-cold-1440/review.jpg`
- `web-app/artifacts/phase06/dev-cold-390/additive.jpg`
- `web-app/artifacts/phase06/dev-cold-390/hold.jpg`
- `web-app/artifacts/phase06/dev-cold-390/invalid.jpg`
- `web-app/artifacts/phase06/dev-cold-390/legacy.jpg`
- `web-app/artifacts/phase06/dev-cold-390/new.film.json`
- `web-app/artifacts/phase06/dev-cold-390/new.jpg`
- `web-app/artifacts/phase06/dev-cold-390/new.json`
- `web-app/artifacts/phase06/dev-cold-390/new.trace.json.gz`
- `web-app/artifacts/phase06/dev-cold-390/page.jpg`
- `web-app/artifacts/phase06/dev-cold-390/review.jpg`
- `web-app/artifacts/phase06/dev-cold-390/scheduled.jpg`
- `web-app/artifacts/phase06/dev-cold-390/today-only.jpg`
- `web-app/artifacts/phase06/dev-cold-390/transition.jpg`
- `web-app/artifacts/phase06/dev-cold-768/new.film.json`
- `web-app/artifacts/phase06/dev-cold-768/new.jpg`
- `web-app/artifacts/phase06/dev-cold-768/new.json`
- `web-app/artifacts/phase06/dev-cold-768/new.trace.json.gz`
- `web-app/artifacts/phase06/dev-cold-768/page.jpg`
- `web-app/artifacts/phase06/dev-cold-768/review.jpg`
