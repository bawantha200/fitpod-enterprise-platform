# M02.6 Phase 04.1 booking engine audit

Audit only. Paths below are relative to backend/src/modules/booking unless named otherwise. Line numbers refer to the pre-integration working tree. The tables describe source inspection, not concurrent execution evidence.

## Gate results

Only backend/docs/booking-rules-phase-04-1.md was added in this phase. Selected baseline passed 193/193 (121 backend, 25 Web, 9 Mobile, 38 foundation, timeline and Admin rules). Additional suites passed 123/123 (73 backend including local PayHere settlement, history, preflight and reporting, 31 Mobile access, history and invitation tests, 19 Web reporting tests). No new tests or operational code. Neon-only booking concurrency, group booking, group wallet, two-round group and paid cancellation integration suites were excluded without changing guards.

PostgreSQL 18.3 reported loopback clusters m02_d17df566821a0fc6 on 62152, m02_fef2d969e67ad532 on 60511 (fresh and upgrade), and m02_5b596f3c38572e37 on 59910. No listeners remained on those ports. Local fixture teardown completed without reported failures. A pre-existing stopped fitpod-m02-4gRFB7 directory was left alone.

04.1 inspection complete. Readiness enforcement and 04.2 through 04.7 pending decisions below. No production-service configuration races, rollback, interruption, deadlock recovery, restart or midnight activation qualified. No Phase 04 acceptance. For later Phase 05 consider permission-aware Admin views, effective dates, validation and impact previews, timeline and disabled publication controls after separate approval.

## Repository checkpoint

Bawantha 1b9299838cdc622f8d1b0fc49200cd2b9b6c157b and remote main ce12c8698181519d50fa55dece2399e9740e19bf share tree 953cca5ab2a244cb07d13824ee20a37245d24356. Preserve local Phase 01 through 03 files and changes to app.js, booking/index.js and the unrelated staff preparation document.

Verified SHA-256 against database/checks/booking_rules_sha256.json.

- 20261222_01_booking_rules_foundation.sql = 55972c0fd47209a1ca850d4e3ca171c18ed2e8278235efb3eb2555933deda958
- 20261222_02_booking_configuration_revisions.sql = 33bffa4f2772716cdc97f498e5fbbfe45f16898f1ff4698c03dd3d5152be4129

## Readers, writers and transaction order

BR denotes repositories/bookingRepository.js, BS services/bookingService.js, GW repositories/groupWalletWorkflowRepository.js and TR repositories/twoRoundGroupRepository.js. A joined locking query does not guarantee a particular order between its targets. Orders below show explicit locks and subsequent writes, excluding implicit index and foreign key locks.

| Path and source | Current transaction, evidence and risk |
|---|---|
| Public durations and availability, bookingRoutes.js 20–47, BR 990–1178, BS 65–506 and 509–531 | Active durations and singleton settings, weekly hours, cleaning windows, exceptions, pods, bookings and price rules. Availability uses a read-only repeatable-read snapshot. Colombo grid starts at midnight. Workout end must precede midnight. Buffer may reach midnight. Minute pricing and existing pod restrictions must survive. No horizon. Blocking includes completed cleaning computed from current settings. BR 112–135 separate conflict helper lacks buffer and is unsuitable for integration. |
| Solo create, BS 534–624, BR 145–252 and 598 | Transaction locks pod, reads settings without coordination, revalidates, expires stale bookings and participants, inserts booking then price breakdown. Five minutes from DB clock overrides stored hold. |
| Recovery and retry, BR 267, 335 | Reads existing commitments. Active conflicts protect the slot. There is no durable solo request key to identify retries after expiry. Preserve recovery with original expiry. |
| Group eligibility and creation, groupBookingService.js 32–80 and 145–194, BR 618–759 | Eligibility quota 12 per 15 minutes. Creation locks pod then accepted friendships for share, reads schedule, capacity, shares and wallet eligibility, expires stale rows, inserts shared booking, price breakdown, participants and workflow in one transaction. Request key and fingerprint support retries. Five minutes hardcoded. |
| Invitations, BR 843–900 and 925–973, GW 9–60 and 105–196 | Legacy response and cancellation lock booking before participant changes. Workflow transaction locks pod then joined booking and workflow before responses. Older staged confirmation adds five minutes to invitation expiry. Preserve both stored stages. |
| Two rounds, TR 36–42 and 79–175 | Shared deadline stored at creation. Review, consent, rejection, removal and organizer cancellation use workflow serialization and participant terms. Preserve round authorizations and deadlines. |
| Settlement and recovery, GW 224–281, TR 177–257, payments/repositories/walletRepository.js 49–86 | Workflow transaction, booking and participant evidence, ordered customer wallet locks, debits, payment evidence, shared passcode and confirmation. TR 205–214 applies one current changeover to both bookings. Must compare each issued occupancy independently. Group runtime also checks schema, switches, encryption, TLS and branch identity. Retain these checks. |
| Solo wallet, BR 403–481 | Transaction locks booking, checks pending provider verification, locks wallet, debits, writes payment and passcode and confirms. Verify expiry after waits, replay and rollback under contention. |
| PayHere checkout and callback, bookingPayhereRepository.js 6–62 and 93–215 | Checkout transaction locks booking and uses issued totals. Notification transaction locks payment and booking together. Preserve late-payment handling, expiry checks and single issuance. Joined locks require coordination review against booking-first paths. |
| Unpaid cancellation, BR 495–548 | Booking lock, pending-state check and expiry or cancellation. Keep verification protections. |
| Paid cancellation, paidBookingCancellationService.js 9–13 and 115–195 | Preview reads eligibility. Write transaction locks pod, booking then passcode. Checks payment verification and funding, revokes by status. Deadline uses original passcode creation plus 60 minutes. |
| Refunds, payments/repositories/paidBookingRefundRepository.js 53–114 | Within cancellation, acquire wallets in order and retain funding, allocation and refund evidence. M03 owns accounting. |
| Expiry and completion, BR 555–594, server.js 62–75 and 113–115 | Minute recovery uses persisted expiry, updates bookings then participants transactionally. Completion updates status independently. Keep blocking until issued occupancy ends. |
| Pass issuance and history, BR 455, GW 271, bookingPayhereRepository.js 211 | Three confirmation paths issue within the payment transaction. Shared access uses one booking pass. Retain validity, revocation and client history behavior. |
| Admin and reporting | No admin reservation creation found. booking-reporting adminBookingCalendarQuery.js 10–68 and adminBookingCalendarService.js 72,188 consume current settings. Details and evidence queries read pass data. Calendar parity needs separate owner review. Admin pricing uses its own advisory lock. Leave prices and issued breakdowns alone. |
| Rules administration and resolver | bookingConfigurationRepository.js coordinated transaction uses READ COMMITTED and singleton SHARE for decisions or UPDATE for publication before database clock and revision. Reuse the same connection and outer transaction. Do not nest BEGIN or resolve outside the writer. |

Proposed order for affected operations is settings first, pods in stable order, bookings in stable order, workflows, participants, payment records and ordered wallets. Include friendship locks before group creation and serialize pass access under booking lock. Check callback discovery again after locking. Existing joined locks and wallet-before-payment inserts need actual race tests before claiming this order. Keep M03 behavior unchanged.

## Readiness decision pending approval

| Verified state | Permitted behavior proposed |
|---|---|
| Known pre-migration schema, explicitly legacy deployment | Preserve original paths. Never classify a query failure as absence. |
| Verified additive schema, no baseline, explicitly legacy | Preserve original paths. Do not initialize anything. |
| Verified baseline, incomplete transition | Block activation. Only explicitly pre-cutover legacy operation may continue. Keep unresolved history visible. |
| Complete transition and compatible writers | Require independent activation intent, verified writer exclusion, complete snapshots for relevant commitments and valid timeline. Resolve under lock on every decision. |

Unknown, partial, contradictory or lost required state must reject unsafe mutations and suppress unreliable availability, including after restart. No automatic fallback. The current shared schema is pre-migration by read-only metadata inspection. This does not itself authorize activation.

### Decisions required before integration

1. Migration 01 adds only occupied_until and paid_cancellation_window_minutes_snapshot on bookings. Its update guard allows inserts omitting both. Migration 02 retains events, with no booking-to-decision link. The current head changes over time. A booking creation timestamp cannot identify the visible revision at the locked decision. Approve an additive migration for paired write-once configuration_decided_at and configuration_revision referencing revision_number, nullable for legacy bookings, or explicitly define capture as transaction-local only and accept loss of exact replay.
2. A singleton lock coordinates cooperating code only. Approve a required deployment mode independent of schema discovery, draining old processes and excluding old database writers at cutover, with a database guard against incomplete new bookings. Include settlement and jobs in the exclusion. No cutover in this phase.
3. Read-only catalog checks found non-null booking_passcodes.created_at default now() (transaction start), no custom triggers on passes or bookings, and UPDATE on the timestamp and DELETE on passes available to the configured role. Unique booking_id prevents simultaneous duplicates. It cannot establish retention or prevent replacement. No historical tampering is inferred. Approve protection for original timestamp and booking association against edits and deletion/reissue while retaining status revocation. Review existing evidence separately. Do not substitute booking creation or payment time.

## Preservation and settings qualification plan

Each row requires actual-service tests for immediate and future applicability, scheduled replacement and cancellation, conflict protection and unchanged Mobile and Web responses. None is qualified for version-aware operation here. Use Asia/Colombo dates and the locked database decision instant.

| Setting | Existing commitments | New decision |
|---|---|---|
| Duration | Keep booked span even if removed | Workout date active list |
| Operating hours | Keep issued slot | Workout date hours and midnight limits |
| Closed weekdays | Keep issued slot | Suppress closed days |
| Cleaning buffer | Block to original occupied_until including completed workouts | Persist workout-date end plus buffer |
| Recurring cleaning | Preserve booked intervals | Exclude workout-date overlaps |
| Exceptions | Preserve booked intervals | Apply dated restrictions |
| Availability interval | Keep off-grid slots blocking | Validate workout-date grid on read and write |
| Solo hold | Never extend on recovery or payment | Persist request-time expiry |
| Group deadline | Keep legacy stages and original shared deadlines | One request-time deadline for applicable stages |
| Paid cancellation | Keep original entitlement and verified anchor | Snapshot request policy, start at original confirmation |
| Advance period | Keep bookings beyond a shortened horizon | Compare workout day with request day under request policy |

A12, unresolved occupancy and confirmation history, stored ten versus effective five group minutes and M03 review of thirteen pending PayHere records remain open. Do not infer missing values. Five-minute availability, three-minute solo holds and zero buffer stay unqualified. Application policy and service checks plus SQL booking_publication_disabled remain closed. No operational changes, shared writes or client changes authorized by this record.
