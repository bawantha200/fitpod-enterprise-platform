# FitPod M02.6 Phase 04 local integration record

Read [the source audit and preservation matrix](booking-rules-phase-04-1.md) and [the three migration contracts and checksums](booking-rules-phase-04-enforcement.md) with this report. The earlier approval requests in the audit are historical. These local changes do not authorize activation, a migration on Neon, publication, A12 or deployment.

## Change inventory

All paths are under backend. Bawantha remained at 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b. Remote main was ce12c8698181519d50fa55dece2399e9740e19bf. Rechecking the shared catalog read-only found no revisions table or deployment gate. Neither approved December 22 migration changed.

Created during the continuation

- migrations/20261223_03_booking_decision.sql
- migrations/20261223_04_booking_writer.sql
- migrations/20261223_05_booking_confirmation.sql
- database/checks/booking_enforcement_sha256.json
- src/modules/booking/repositories/bookingReadiness.js
- src/modules/booking/repositories/bookingSchedule.js
- tests/bookingEnforcement.postgres.test.js
- docs/booking-rules-phase-04-enforcement.md
- docs/booking-rules-phase-04-results.md

Changed under src/modules/booking

- controllers/bookingController.js
- repositories/bookingConfigurationRepository.js (existing local Phase 02 file, factored the locked timeline read out of the transaction wrapper)
- repositories/bookingRepository.js
- repositories/bookingPayhereRepository.js
- repositories/groupWalletWorkflowRepository.js
- repositories/twoRoundGroupRepository.js
- services/bookingService.js
- services/paidBookingCancellationService.js

Existing staff documentation, Phase 03 registration, frontend applications, payment module, accounting, pricing, identity, M06 and environment files were left alone.

## Checkpoints

| Checkpoint | Local evidence |
|---|---|
| 04.1 | Inspected legacy reads and writes, verified checksums, added migrations, identity and readiness checks. PostgreSQL rejected partial evidence, wrong terms, stale revisions, anchor changes, direct deletion of a live pass, mixed logins, incomplete shared workflow and simulated downgrade. Existing cascade and revocation succeeded. |
| 04.2 | Optional date on GET durations. Without a date the versioned path uses the current Colombo day. Read transactions use repeatable read and allow a shared row lock. Schedule adapter uses the existing resolver and pricing engine. Legacy labels remain unchanged. The versioned duration model has no label, so it renders the minute count followed by “minutes”. |
| 04.3 | Production createBooking raced on two checked-out sessions. Exactly one succeeded, with one conflict. A 1,500 synthetic price, six-minute hold, 60-minute entitlement, 20-minute buffer and revision 3 were verified. No new solo idempotency key. Recovery uses the existing hold. |
| 04.4 | createGroupBooking, respondTwoRound and processTwoRound ran on the migrated local schema. The booking and both stages shared the same nine-minute deadline down to microseconds. Request replay returned the same id. Legacy staged five-minute separation survived migration. The versioned path requires the existing exact authorization protocol. |
| 04.5 | A repeated group settlement retained two payment records and one pass. A synthetic PayHere write lost issuance permission, rolled back, retried successfully and returned already_processed on replay. An inconsistent revision head blocked new issuance while the callback still completed. Both authenticated synthetic callback routes also ran in the original PostgreSQL suite. |
| 04.6 | The production cancellation preview returned 60 minutes for an existing group and 75 minutes for a newer solo booking from their respective issuance timestamps. Concurrent cancellation requests produced one refund receipt and one replay. A pending provider payment remained protected. Expiry scans use the original deadline. |
| 04.7 | Disposable service races and failure tests are detailed below. Admin calendar parity exposed a schema lookup issue. Readiness now inspects the resolved legacy relation and rejects shadowing when the corresponding public table exists. |

The 04.2, 04.3 and 04.4 regression checkpoints each passed 155 backend tests and the evolving enforcement scenario. The payment checkpoint initially failed three callback tests. Locking the booking inside the payment query preserved the existing query result shape. The expiry checkpoint initially failed a transaction-sequence test. Removing an unnecessary settings read restored expiry independence. Both checkpoints then passed 155 backend tests, the enforcement scenario and nine PayHere PostgreSQL tests. No existing test file was edited.

## Readiness and transaction boundaries

The new readiness reader checks the session identity independently of database object discovery. The restricted login fails closed without the required objects. An ordinary legacy login can use the pre-migration schema, or all installed safeguards while the gate remains closed and no versioned booking has been issued. Partial installations fail closed. A baseline alone remains in transition. In required mode the restricted session must find the singleton, baseline, required booking and confirmation triggers, restricted insert privileges and no unresolved live occupancy, cancellation or confirmation evidence. The locked resolver then validates the complete timeline. The activation function is installed false. A cutover must still have an independent owner review of pending provider evidence, group history and authorization grants.

| Operation | Order and recovery |
|---|---|
| Versioned availability and durations | Singleton SHARE then committed timeline and clock in the same transaction. Existing orders use stored occupied_until. |
| Solo and group | Singleton SHARE, pod UPDATE, accepted friendships where applicable, authoritative schedule and price check, stale booking and participant expiry, issue_booking rechecks the watermark and scalar terms, inserts, price breakdown, participants and workflow before commit. |
| Admin publication | Singleton UPDATE then impact and timeline checks. Production policy and SQL barrier stay closed. |
| Group decision and settlement | Settings SHARE on restricted session, pod, joined booking and workflow, participant changes, wallets ordered by customer and payment writes. Repeated settlement uses issued terms. Existing joins retain pod serialization. |
| Checkout and provider callback | Settings SHARE when available for restricted sessions. Booking before payment via inner locking query. Durable late-money behavior stays with M03. |
| Solo wallet | Settings SHARE on restricted session, booking, pending provider check, wallet, ledger and payment, pass and confirmation. A rejected confirmation rolls the transaction back. |
| Paid cancellation | Settings SHARE on restricted session, pod, booking, pass, existing funding checks, ordered wallets and refund evidence. |
| Expiry and completion | No dependency on timeline. Booking then pending participants for expiry. Completion changes status and keeps the occupied interval. |

## Settings coverage

| Setting | Exercised behavior |
|---|---|
| Durations | Replaced 60 with 45 minutes. Stale selection was rejected. |
| Weekly hours | Effective 08:00 to 15:00 Colombo gave an initial 02:30 UTC slot. |
| Closed weekday | No slots. |
| Cleaning buffer | Scheduled 15 to 20, then scheduled 25, replacement 30 and cancellation back to 20. Issued occupancy persisted. A later reservation captured ten minutes. |
| Recurring cleaning | A 09:00–10:00 exclusion blocked overlapping choices and the direct writer. |
| Exceptions | A dated closure suppressed slots. |
| Grid | Changed to 30 minutes. Price for 45 minutes remained 1,125 at the original hourly rate. |
| Solo hold | Immediate six minutes, replay checked against stored evidence. |
| Shared deadline | Nine minutes and exact workflow equality. Settlement raced a change to ten minutes. |
| Paid cancellation | 60 and 75 minute windows coexisted. |
| Horizon | One-day policy rejected distant new reads and writes while an earlier request remained recoverable. |

The same resolver handles cancellation and replacement of scheduled changes. The scenario exercises those operations on the buffer. It does not exhaust every combination of setting, amendment, and client. Existing Web and Mobile tests provide regression evidence. No active client deployment was exercised.

## Race and failure evidence

PostgreSQL 18.3 cluster m02_ce0a9ac979331b56 on 127.0.0.1 port 57499 checked actor, database, directory, host, port and random cluster identity for every connection. The harness stopped the cluster and asserted removal of its temporary root. No credentials are recorded here.

- Two solo attempts, mixed solo and group, and two group attempts each produced a single successful hold. Group retries reused request identity.
- Observed real singleton lock waits with pg_blocking_pids. Publication and scheduled cancellation went first, replacement waited for a booking. The stored watermark and occupancy matched the winner. A fresh connection rebuilt the timeline. A later replay still recovered the original policy.
- Wallet versus expired hold, a timely PayHere confirmation versus expiry, group settlement versus expiry, group settlement versus publication, duplicate provider callbacks, cancellation versus pending verification, and simultaneous refund replay ran against real service or repository functions.
- Forced a deadlock using test-only advisory locks. PostgreSQL selected one victim with 40P01 and the connections were reused after rollback. This does not establish automatic retry of financial transactions.
- Closed an actual client after writing a breakdown and before commit. No booking survived. The same request then succeeded on a healthy session.
- Date-specific activation used Colombo midnight and persisted future events. No live clock was changed. The restart check used an independent connection and persisted state. It did not reboot a production server.

## Boundaries and next phase

Final local regression result was 316/316 unchanged tests plus one new passing multi-scenario PostgreSQL integration test. The baseline comprised 121 backend, 25 Web, 9 Mobile, 38 foundation and rules, 73 additional backend, 31 additional Mobile and 19 additional Web tests. The final complete run used the original fixture timeouts and reported zero skips or failures. The five guarded suites are outside this selection. Both publication barriers were checked after fixture publication.

Earlier retries included one diagnostic with a longer initdb timeout. Automatic review blocked recursive removal of an interrupted fixture. Six stopped initialization directories remained after the retries. Temporary password files were cleared and verified empty. The temporary directories under the user temp root were fitpod-m02-JONP44 and fitpod-staff-session-test-wXxsHr, -YFOnXa and -8W5B4a. Two under backend/node_modules were fitpod-staff-session-test-DZFGZ3 and -jeRYtG. The earlier stopped directory fitpod-m02-4gRFB7 was not touched. Successful test fixtures performed their own teardown.

Verdict is locally qualified for the covered scenarios. No operational acceptance or authorization to publish is implied.

Retain explicit owner cutover, M03 review, the A12 transition, isolated role provisioning, reporting and website review, full client acceptance, and separate authorization for any Neon execution. Five Neon-only suites remain deferred. A localhost simulation cannot prove Neon role grants, TLS, branch routing or real provider behavior. Keep the existing ten versus five group discrepancy and thirteen pending PayHere records unchanged. Five-minute grids, three-minute solo holds and zero cleaning buffers remain unavailable.

If separately approved, Phase 05 should cover permission-aware Admin reads, editable validated settings, future schedules, impact and conflict previews, replacement and cancellation history, and disabled publication controls until a further approval.
