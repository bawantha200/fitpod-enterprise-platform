# Phase 10.4 — Isolated Wallet financial enforcement

## Decision and boundaries

**GO for review of the isolated implementation. NO-GO for deployment, shared database expansion, status controls or real settlement.** Phase 10.5 requires a separate decision. No changes to shared payments DDL, ordinary startup, credentials, customer clients, Admin routes or production permissions. No gateway, Tuya, Neon or persistent demo interaction.

Baseline Rojitha 86413cb, five unpublished commits and 58 status entries before work. Reviewed Phase 10.1–10.3, the four Wallet proposals and the disposable fixture. This phase adds no acceptance credit. Wallet Management remains 66.7% (6/9), customer 87.5%, Admin 50%.

## Enforcement boundary

Only the new disposable test helper sets FITPOD_WALLET_LIFECYCLE_TEST=1. A requested gate outside NODE_ENV=test throws. With the flag absent the original database paths require no status column or lab schema. The isolated gate requires wallet_lab.ready(), a postgres fixture session on loopback with no Neon marker, an expanded non-null column, validated constraint and enabled debit trigger. Missing prerequisites fail closed. Do not add this flag to local or deployment profiles. No fallback to owner credentials.

The database trigger compares OLD and NEW balance on UPDATE and refuses a decrease on a non-active wallet. It protects the existing Café definer without widening Café access. The application locks the wallet for new admissions and recognizes a settled group replay before applying current member restrictions. Reads, eligible credits and direct card paths stay independent. Error middleware allowlists WALLET_INACTIVE (409) and WALLET_POLICY_UNAVAILABLE (503). The Café repository translates private SQLSTATE FW001 on the debit path. Existing UI and specialized error handlers may use a generic message.

### Verified writer inventory

Paths relative to backend/src/modules. WR means payments/repositories/walletRepository.js. Unless stated otherwise all writes are inside existing caller transactions.

| Operation and owner | Existing boundary and protection | Isolated enforcement |
| --- | --- | --- |
| customer-identity/services/customerProvisioning.provisionCustomer, shared runtime | Account and profile transaction inserts zero wallet by customer, unique owner | Default ACTIVE, named columns unchanged |
| payments/controllers/walletController.createTopup → WR.createTopup, Booking role | UUID request key per customer, conflict replay validates amount/platform. Simple LAN serializes pending reuse with advisory lock | In enabled mode both paths begin a transaction, lock Wallet before insert, preserve LAN advisory-before-row order. An inactive retry cannot obtain a new handoff. Existing status GET remains available |
| walletController.createPayhereNotify and WR.markTopupPaid | Signature check, lookup and verified terms, payment row and Wallet upsert, TOPUP ledger in one settlement transaction | Separate receipt commit first. Conditional settlement remains independent of current activation. See matrix |
| WR.markTopupStatus and public.finish_unsuccessful_topup | Conditional failure/cancel update, no balance operation | Preserved. Order status reads and pending lookup remain owner scoped. Existing holdPayhereNotification maintenance handling is separate and unchanged |
| booking/repositories/bookingRepository.payBookingWithWallet → WR.recordBookingDebit | Booking lock, owner and hold validation, wallet lock, conditional balance decrement, payment, ledger, confirmation, passcode and access intent in one transaction | Recheck under lock, database backstop on decrement. No automatic cancellation or credential changes |
| booking/services/groupBookingService, bookingRepository, groupWalletWorkflowRepository.recordGroupResponse | Eligibility estimates and consent before settlement | Both WR eligibility queries filter inactive wallets. Estimates never guarantee admission |
| groupWalletWorkflowRepository.settleGroupWorkflow/commitGroupPayments → WR.debitGroupBookingWallets | Booking then ordered customer wallets, authorization limits and payment/ledger replay comparison | Reject the entire new batch if any locked member is inactive. Paid replay remains valid. No partial shares |
| booking/services/paidBookingCancellationService.cancelPaidBooking and payments/repositories/paidBookingRefundRepository.creditCancelledBookingPayments | Locked cancellation and ordered wallet credits, unique original payment and linked ledger evidence | Original amount and refund policy preserved. Inactive owner receives eligible credit without reactivation |
| cafe/controllers/cafeOrderController.pay → cafe/repositories/cafePaymentRepository.initiate → public.cafe_wallet_entry | Café runtime, order, material and payment locking, existing checked view and restricted ledger definer. Conditional debit, inventory and promotions share transaction | Trigger denial unwinds pending payment and adjustment work. Direct card checkout bypasses the Wallet debit path |
| cafePaymentRepository.cancelCustomerOrder/rejectPaid/notify/resolve, cafeOrderRepository.changeStatus | Eligible credits via same ledger function, order/payment validation and duplicate type check | Credit allowed after freeze. Staff rejection and late success policies unchanged. Customer card refunds use cafe_card_refunds and cafeCardRefund.processNext separately |
| Admin, maintenance and demos | No existing Admin balance writer found. 20261202_backfill_customer_wallets.sql and historical_customer_profile_wallet_repair.sql create missing rows. access-demo/install.cjs is fixture-only | None executed. Never use provisioning or maintenance to unfreeze an account |

## Transaction ordering

The serialization point is the wallet row lock, held until commit or rollback. A local debit committed before deactivation remains valid. A waiting debit rechecks the new state. Reactivation releases subsequent eligible operations without touching money. A lifecycle transition locks only its wallet and appends one audit event. Group wallets retain sorted acquisition order. Neither a consent estimate nor an uncommitted checkout overrides the final check. No new external I/O inside financial transactions. Competing session tests observe PostgreSQL blocking via pg_blocking_pids before releasing the first lock. This is evidence for those interleavings, not a general proof of deadlock freedom.

## Authorization and retention

The internal transition helper accepts an already verified principal, never a client-supplied actor. It checks SUPER_ADMIN with portal access, full access and admin.wallets.update. The lab operator alone receives transition execution. The NOLOGIN definer has status-only update, limited identity and audit access and a fixed search path. No endpoint, login or membership was added. Ordinary read permission alone cannot authorize a change. Agent identity must ultimately be bound to a trusted server session. This fixture does not provision a real privileged connection.

The transition checks expected event count and correlation under lock, preserves same-state no-ops and records actor, staff profile, previous/new states, wallet ID, reason and version in audit_logs. Conflict or audit failure aborts the change. The fixture proves feasibility only. Event retention, actor validation on privilege changes, reason taxonomy, immutable storage, replay semantics and correlation namespace require approval.

## Capture and reconciliation matrix

Only recognized PayHere TOPUP notifications after the existing signature verifier enter this path. The merchant signature authenticates order, amount, currency and status but excludes payment_id. Treat the latter as a reported reference. No automatic recovery based on that field alone. The existing sandbox maintenance SQLite store is maintenance-specific. Neither a terminal payment nor the posted ledger can represent an additional conflicting capture without rewriting history. The disposable proposal therefore introduces one lab-only receipt relation and a restricted review view, with no edits to the shared payments table.

| Evidence / current payment | Result |
| --- | --- |
| Invalid signature, unknown order, malformed observation | Deny, no credit. Invalid signature 400, unknown order 404. Unrecordable evidence fails without success acknowledgement. |
| Status 0 or unknown pending result | No financial change. Existing verification remains in place. |
| -1, -2, -3 | Existing conditional unsuccessful path only. Cancellation can be represented by FAILED plus cancelled_at. Negative events after success cannot reverse it. |
| Signed success with conflicting amount/currency | Persist well-formed observation for review and return 400. No credit. |
| Signed success for clean PENDING, matching LKR amount, one observation, wallet exists, no linked ledger entry or conflicting reference | Serialize on payment row. Update once to SUCCESS, add the authoritative database amount and insert one ledger record. An intervening freeze does not block this credit. |
| SUCCESS replay | No new financial effects. Matching settled evidence drops out of the review view. Divergent reference or missing matching ledger stays visible. |
| FAILED, cancelled or terminal CANCELLED | Retain capture, preserve terminal status and existing reference. No auto-reopen, credit or refund. |
| EXPIRED | Same nonpending rule. Current shared constraints exclude EXPIRED PayHere rows. No artificial live state created. |
| Missing Wallet, missing reference, multiple observations, reused reference, existing payment evidence or unexplained ledger | No automatic settlement. Keep unmatched evidence for investigation. |
| Failure before receipt persistence | No success acknowledgement. Requires gateway redelivery or independent retrieval. |
| Disconnect or failure after receipt commit | Durable receipt remains visible. Payment, balance and ledger roll back as a unit if settlement fails. Reprocessing a verified matching pending event can settle once. |

The dedicated Booking client first inserts a normalized receipt in autocommit. The key covers payment UUID, reported reference, amount and currency. A later transaction locks the payment and checks for prior posting and conflicting evidence using a fresh statement snapshot. Successful acknowledgement means received, not necessarily credited. The reviewer role has SELECT on wallet_lab.review only. It identifies the linked merchant order, expected amount, observed terms and payment state, without a resolution mutation. No public endpoint or automatic reconciliation job exists. Booking runtime can insert and read receipts but cannot edit or delete them. The reviewer and operator are fixture-only NOLOGIN roles with no grants to existing users.

Before deployment require an owner-approved immutable intake and retention design, independent authoritative reference verification, discrepancy alerts, replay authorization and resolution runbook. Never settle an ambiguous terminal capture by repeating checkout. Consider out-of-order signed observations and a forged unsigned reference, including concurrent cross-order reference collisions. Unique gateway references remain a final integrity barrier. This fixture does not prove provider retrieval, delivery guarantees or production dispute handling. No raw signatures, secrets, tokens or free-form gateway payloads are persisted.

## Test evidence

Executed with synthetic process configuration, test-only loopback database placeholder, cleared gateway and restricted connection overrides, Neon regression switch off, local PostgreSQL 18 tools, and an ephemeral test key. The existing fixture checks the actual loopback address, private cluster data directory and database name. It installs the guarded SQL only in a disposable database and cleans it up. Synthetic actors use SET ROLE to reproduce restricted rights. No permanent grants. In the lab only, the existing checked Café view is projected over the consolidated cancellation column. No real payments or network verification.

Commands from the respective package directories, with PowerShell process setup omitted to keep credentials out of the report:

```powershell
# backend
node --test --test-concurrency=2 tests/adminRbac.postgres.test.js tests/adminWallet.postgres.test.js tests/accessStartup.test.js tests/customerFields.test.js tests/customerSession.test.js tests/cafePayment.postgres.test.js tests/accessWorker.postgres.test.js tests/accessRepository.postgres.test.js tests/payhereSettlement.postgres.test.js
$names='tuyaContractProvider','accessLifecycle','accessPersistence','demoAccess','bookingAvailability','bookingCancellation','bookingCreation','bookingDurations','bookingHistory','bookingLifecycle','bookingPayhere','customerBookingOptions','groupBooking','groupWallet','paidBookingCancellation','walletPayhere','webBookingCheckout','cafePayhere','localDevelopmentStartup','protectedLan','simpleLanPayhere'
$files=$names | ForEach-Object { "tests/$_.test.js" }
node --test --test-concurrency=2 $files
node --test tests/walletLifecycleProposal.postgres.test.js
node --test --test-concurrency=1 tests/walletPayhere.test.js tests/groupWallet.test.js tests/payhereSettlement.postgres.test.js
# customer-mobile
node --test --test-concurrency=2 test/trackB2.test.cjs "tests/*.test.js" "tests/*.test.cjs"
# web-app
node --test --test-concurrency=2 "tests/*.test.js" "tests/*.test.cjs"
```

| Suite | Pass | Fail | Skipped |
| --- | ---: | ---: | ---: |
| Existing backend and disposable PostgreSQL, Admin Wallet, RBAC, customer, access worker and settlement | 51 | 0 | 0 |
| Backend feature suites including Wallet, Booking, Café and access policy | 167 | 0 | 0 |
| Mobile | 136 | 0 | 0 |
| Web | 313 | 0 | 0 |
| Wallet proposal and enforcement including parent test | 21 | 0 | 0 |
| Unique Node results | 688 | 0 | 0 |

The 675 baseline includes eight results in the original proposal test. The extended fixture adds 13. The first enforcement run failed five subtests and their parent because a callback parameter was shadowed by a later local amount declaration, preventing credits and invalidating a dependent balance assertion. Renamed the reported amount and retained the authoritative database amount for posting. The corrected 19-result suite passed. Two additional edge tests brought the final suite to 21. The final targeted legacy callback, group and PostgreSQL rerun passed 29/29, excluded from totals.

Isolated evidence includes failed admission racing a freeze, successful debit before freeze, concurrent reactivation, group rejection and paid replay, Café rollback, one eligible Booking and Café credit despite duplicate calls, read access while inactive, independent synthetic card handoff, top-up key reuse, concurrent captures, delayed failure, invalid signature, terminal and amount discrepancy retention, missing and reused references, admission without schema, audit conflict rollback and direct privilege denials. The interruption check closes a connection after receipt insertion and injects a denied ledger write before retry. The role and data checks use synthetic fixtures, not production operations.

No full process crash, actual provider replay, hardware test, interactive Web/Mobile acceptance or production migration was performed. No direct test of every group deadline, booking-card checkout under freeze, cross-order race, connection-loss-at-COMMIT or physical outage. Existing regression evidence for unmodified Booking, authentication and Smart Access paths is separate from the enabled fixture. The fixture tests current failed-plus-cancellation-timestamp semantics. No new synthetic CANCELLED or EXPIRED PayHere status was forced into an incompatible schema.

## Requirements, changes and next decision

| ID | Requirement | Assessment |
| --- | --- | --- |
| W1 | View Wallet Balance | Complete, inactive reads tested |
| W2 | View Wallet Details | Partial, deployment and lifecycle display pending |
| W3 | View Wallet Transaction History | Complete, inactive reads tested |
| W4 | View Transaction Details | Complete under prior principal-path rubric |
| W5 | Manage Wallet | Partial, read-only Admin directory |
| W6 | Activate Wallet | Missing end-user operation, fixture foundation only |
| W7 | Deactivate Wallet | Missing end-user operation, fixture foundation only |
| W8 | View Customer Wallets | Complete under Phase 10.2 rubric |
| W9 | Search Customer Wallets | Complete under Phase 10.2 rubric |

Files under backend, relative to this phase:

- database/proposals/wallet/05_isolated_enforcement.sql — disposable role restrictions, guard, internal transition and receipt review.
- src/modules/payments/services/walletLifecycle.js — lab readiness, row locks, receipt and transition helpers.
- src/modules/payments/repositories/walletRepository.js — gated eligibility, admission, debit and settlement.
- src/modules/payments/controllers/walletController.js — verified callback observation and mismatch response.
- src/modules/cafe/repositories/cafePaymentRepository.js — debit readiness and error translation.
- src/shared/http/errorMiddleware.js — safe public error allowlist.
- tests/walletLifecycleProposal.postgres.test.js — retains earlier proposal suite and invokes the new tests.
- tests/fixtures/walletEnforcement.js — isolated roles, callback simulation, concurrency and replay.
- docs/phase-10-4-wallet-financial-enforcement.md — this report.

Existing uncommitted work retained. No staging, commits, push or deployment. Proposals 01–04 unchanged. Do not run 05 outside its guarded disposable harness.

### Phase 10.5 roadmap, pending approval

1. Obtain finance decisions on pending external orders, authoritative capture review, late receipts, absent wallets, refund destinations, unconsumed group consent and retry policy. Never infer manual monetary authority from this phase.
2. Coordinate with Booking on eligibility and missed deadlines, Café on the trigger and error mapping, authentication owners on actor binding and audit retention, and database owners on trigger performance, locking and least privilege. Existing Booking role can insert payments directly. The new top-up admission guard is at the application transaction boundary and is not a database-wide prohibition for arbitrary SQL. Review any alternate writers before deployment.
3. Qualify a restricted intake and review service, receipt retention and alerting. Require approved evidence-based procedures before resolving discrepancies. Verify mixed-version rollout separately. The lab flag, fixture-only objects and synthetic identities are not a deployment package.
4. Only after approval, prepare protected lifecycle UX, reason and correlation, stale version conflicts, session revocation and customer messaging. Repeat full flow and concurrency tests before any exposure. No transition endpoint or control is authorized here.
