# Phase 12.2.1 — Restricted Booking settlement recovery

## Root cause

The opt-in test `disposable loopback cluster: booking enforcement` failed at the first pair of concurrent solo holds. The stack points to `bookingContact.js` and the fixture's `Promise.allSettled` assertion. It takes place after BEGIN, before hold creation, pricing or gateway settlement. The existing contact lookup selects `u.email` from `customer_profiles cp JOIN users u ON u.id = cp.user_id`, filters by profile, deletion and optional logged-in user, and takes `FOR SHARE OF u`. PostgreSQL denied the table operation with SQLSTATE 42501. The fixture role assertions also reproduce 42501 with an explicit email read.

The disposable database is `postgres` in a private PostgreSQL 18 loopback cluster whose marker, port and data directory are checked during startup. Both current and session role on the failing writer were `fitpod_booking_v4`. That writer had SELECT(id) on users at the point of failure. It lacked email access and the user row lock privilege. The custom fixture writer was not the application's configured Booking pool. The helper therefore used its compatibility path and tried the identity lookup on the writer. This contact path and role separation predate Phase 12.2 card verification. No settlement trigger, passcode function, OAuth call or access worker was involved in the reproduced failure.

There was a separate runtime checkout concern. The initial PayHere checkout query joined users for the display name on the Booking pool even though the contact path already validates the owning customer. Checkout now obtains that name from the same authorized identity lookup as the canonical email, with the same profile and user filters. Profile phone stays on the Booking query. The change does not add any privilege to the Booking writer.

## Fix and permission boundaries

The solo hold repository accepts an internal identity pool dependency for fixtures. When no dependency is supplied, the application continues to choose the existing shared identity session when the configured restricted Booking pool is active. The shared identity transaction stays open until Booking commit or rollback. The opt-in suite now uses a separate fixture session with current and session role `fitpod_shared_runtime`; its temporary grants allow SELECT of users.id, email, name and deleted_at, UPDATE privilege on users.id to allow PostgreSQL row locking, and SELECT of customer_profiles.id and user_id. The helper issues a scoped contact read and rolls back the identity transaction. No Booking writer or publisher grants were added by this correction.

The fixture checks that the Booking writer cannot read the email and that its modeled shared identity session cannot read password_hash. Existing negative checks and publication protection remain in the suite. The fixture includes pre-existing phase-specific grants, including later broader reads for other scenarios. A passing phase in that fixture does not establish that every production runtime grant is least privilege. No deployed role, membership, function ownership, search path or RLS configuration was inspected live or modified. Existing restricted Booking writes, publisher policy enforcement and application-level ownership checks remain separate controls.

Changed application files are `bookingContact.js`, `bookingRepository.js` and `bookingPayhereRepository.js` in the Booking repository folder. Tests changed in `bookingEnforcement.postgres.test.js`, `bookingPayhere.test.js` and `walletPayhere.test.js`. No SQL proposal or deployment change was introduced.

## Settlement and acceptance boundaries

Phase 12.2 still requires authoritative PayHere Retrieval on both Booking callback routes, checks identity and ownership, uses transaction locks and retains the existing review and access behavior. No financial operation was performed outside disposable tests. Refund destination and eligibility are unchanged. Explicit recovery is scoped and bounded. Unattended scheduling, resolution of conflicting gateway evidence and original-card refund policy remain due. Both approved Wallet Sandbox attempts remain unused.

## Verification

The complete opt-in enforcement test passed with zero failures or skips. It exercised publication and confirmation guards, concurrent hold admission, restricted settlement, group Wallet paths, refunds and lifecycle assertions. Run it from backend with M02_LOCAL_PG=1, NODE_ENV=test and an unreachable loopback DATABASE_URL placeholder using node --test tests/bookingEnforcement.postgres.test.js. The harness provisions its own temporary cluster and verifies its identity.

The selected backend regression run passed 87 tests. The final Booking creation and PayHere unit rerun passed 41, of which nine overlap with the selected run. The Web suite passed 317 and Mobile passed 145. Combined with the separate enforcement test, 582 unique test counts passed with zero final failures or skips. The earlier reproduction failed as expected. An interim fixture still routed other solo holds through the wrong identity session and was corrected. A changed checkout SQL assertion initially failed and now verifies the contact query includes the name while the Booking writer query excludes the users join.

Web production build, targeted ESLint, Mobile syntax and Git whitespace passed. No connected Android or external gateway acceptance was performed. Phase 12.2 and Phase 12.1 counts are historical evidence.

## Requirement matrix

| Requirement | Status |
|---|---|
| BP1 Refund Booking Payment | Partial |
| BP2 Pay for Booking | Partial |
| BP3 Calculate Participant Payment Share | Complete |
| BP4 Deduct Booking Payment | Complete |
| BP5 Pay Individual Booking Share | Partial |
| BP6 View Booking Payment Details | Partial |
| BP7 Validate Wallet Balance | Complete |
| BP8 Complete Booking Payment | Partial |
| BP9 Track Participant Payment Status | Complete |
| BP10 View Booking Payment History | Partial |

The score remains 70%. The contact separation fix does not change external evidence, end-to-end client qualification or operational readiness. Phase 12.3 is GO for local work after explicit approval. Shared Neon and production remain NO-GO.
