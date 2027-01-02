# Phase 11.2 — Wallet payment settlement

## Decision and scope

Local changes on Rojitha, HEAD 86413cb, five commits ahead of the locally recorded upstream. No remote publication presumed. Phase 11.1 and the Phase 10.6 acceptance report and deployment checklist remain the baseline. No shared migration, historical payment repair, new payment endpoint, automatic financial job or change to customer UI.

## Finding and contract

Before this change, backend/src/modules/payments/controllers/walletController.js:239–310 discarded the result of markTopupPaid. The UPDATE in repositories/walletRepository.js:295–309 required PENDING. A zero-row result rolled back but the caller still sent 200. That covered a valid duplicate, late success after terminal failure, cancellation and an unknown transition with the same response. Lab review outcomes were also not distinguished. Pending, unsupported and negative codes reached a generic acknowledgement. A chargeback could be treated as a failed attempt. Booking dispatch and the maintenance path are separate. The latter already validates and persists sandbox receipts before acknowledging them, or declines during maintenance.

The [PayHere Checkout API](https://support.payhere.lk/api-&-mobile-sdk/checkout-api) authenticates merchant ID, merchant order, amount, currency and result code via the checkout checksum. The reported payment ID is outside that checksum. Redirects cannot establish payment. The [Retrieval API](https://support.payhere.lk/api-&-mobile-sdk/retrieval-api) supplies merchant-account evidence by order through OAuth. No live API or sandbox account call was made.

The existing payhereService.js:67–95 continues to verify the merchant and Web/Mobile checksum. Wallet success now requires exactly one retrieved record for the stored order, matching LKR amount and reference, RECEIVED status and matching merchant when returned. OAuth credentials must belong to that same merchant. A different, missing, ambiguous, reversed or uncertain identity cannot authorize a credit. The checkout merchant secret is never used as the OAuth secret. The merchant account association when the payload omits merchant ID must be verified operationally.

## Transition policy

| Stored state and evidence | Action | Wallet effect |
|---|---|---|
| Pending, matched capture | Lock, revalidate, post and commit | One credit |
| Failed, cancelled or expired, matched late capture | Persist LATE_SUCCESS review, including historical cancellation representation | None until adjudicated |
| Success with matching payment and exactly one correct ledger posting | Acknowledge replay | None |
| Success followed by failure or cancellation | Conditional negative update leaves success intact | None |
| Missing or conflicting ID, wrong order, multiple results | Reject or defer without acknowledging settlement | None |
| Signed pending | Acknowledge informational notification, no success transition | None |
| Signed -1 or -2 | Finish eligible pending attempt through existing routine or legacy fallback | None |
| Signed -3 or retrieved CHARGEBACKED | Record CHARGEBACK review, never reverse automatically | None |
| Refunded, reversal in progress, unknown status | Decline success, require authoritative resolution | None |
| Unavailable retrieval, unavailable review routine or interrupted write | Non-success response. Retry a scoped read later | No partial posting |

A late success is evidence of possible money received, not proof that the previous failure was only local. Neither a timestamp nor a local negative status establishes that distinction. No automatic reopening. Review acknowledgement means a retained case, not a posted credit. A signed pending or negative callback acknowledges only that event. HTTP 400 rejects malformed status, checksum or amount, 404 unknown order, 409 conflicting evidence, 503 unavailable verification and 5xx database failure. No provider redelivery guarantee is assumed.

## Atomicity and recovery

services/walletSettlement.js performs bounded OAuth and retrieval reads before opening a transaction. The scoped recover(orderId) entry point retries unavailable reads at most three times with backoff. It is for a trusted caller with a separately approved order, not an HTTP route, bulk scanner or running scheduler. It uses durable local order state, not a browser token or process cache. Database exceptions propagate for safe retry. After interruption, read the same order again. Never create a replacement charge.

repositories/walletRepository.js takes the payment lock and checks row UUID, owner, merchant order, method, amount, previous status, existing reference and ledger. The conditional payment update, Wallet upsert and linked transaction commit together. The unique gateway index arbitrates concurrent claims. A replay checks the actual posted ledger before success acknowledgement. Failures roll back. The isolated lifecycle additionally persists capture observations and serializes inactive admission. It retains terminal conflicts without treating them as verified postings. Its lab functions remain unavailable during normal startup.

## Database review and release conditions

Read-only restricted catalog inspection confirmed record_payhere_payment_review(text,text,numeric,text) execution by fitpod_booking_v4. The existing function checks session role, payment kind, merchant reference, amount and uniqueness. Its payment_id/event primary key prevents duplicate cases. It stores event and received time, not raw callback data. The deployed guard_payment_lifecycle admits some late transitions but does not require the application to take them. No broad grants or new payment columns needed. On older schemas without the review routine, decline acknowledgement instead of silently losing the case.

Only LATE_SUCCESS and CHARGEBACK are supported. Temporary failures and ambiguous IDs do not create invented review events. Non-2xx alone is insufficient for guaranteed recovery. Before shared deployment assign an operator for unresolved notifications, qualify scoped recovery and decide whether durable intake for other exception categories is required. No automatic scan of historical payments. No shared DDL proposed for this scoped flow.

Confirm PAYHERE_APP_ID, PAYHERE_APP_SECRET, explicit PAYHERE_SANDBOX, matching OAuth scope, merchant and platform checkout settings in the intended environment before rollout. Missing or mismatched OAuth settings stop automatic credit. Validate access, response timing, provider scope and retrieval lag separately with approval. No live verification or production release authorization.

## Changed files

Relative to backend:

- src/modules/payments/controllers/walletController.js — validate posted fields and map settlement, review and failure responses without exposing exceptions.
- src/modules/payments/services/walletSettlement.js — OAuth retrieval, strict matching, conflict handling and explicit one-order recovery.
- src/modules/payments/repositories/walletRepository.js — identity snapshot, locking, ledger checks, review dispatch and conditional posting.
- tests/payhereSettlement.postgres.test.js — mock retrieval and test review, ambiguity, rollback, recovery, duplicate identity and concurrency.
- tests/walletRetrieval.test.js — mock the HTTP transport, scope, ambiguity and retry limit.
- tests/cafePayment.postgres.test.js — supply snapshot and align disposable Booking ledger access with four required read columns.
- tests/groupWallet.test.js and tests/fixtures/walletEnforcement.js — model the locked payment and pass settlement evidence in direct repository tests.
- docs/phase-11-2-wallet-payment-settlement.md — this report.

## Evidence boundaries

PayHere was mocked at the lookup boundary in database tests and fetch boundary in transport tests. Disposable PostgreSQL exercises actual constraints and transactions. The ordinary test fixture models review uniqueness and cancellation semantics, not every deployed function authorization check. Separate restricted fixtures exercise ledger and inactive-Wallet paths. No production-like financial claim follows from the mock.

The first combined run caught a fixture permission denial (42501) and two 200 responses where Simple LAN expected one new order and one replay. A pending test case shared the same synthetic owner. The test now leaves the existing independent Simple LAN scenario first, uses distinct mock response names and grants only the required ledger reads in the disposable Café fixture. No live grants changed.

Coverage includes normal WT/WB credit, failed and cancelled late review, unavailable evidence, malformed checksum and merchant, amount and currency mismatch, unknown orders, conflicting and reused IDs, concurrent and repeated success, delayed failure, chargeback and refunded evidence, a forced ledger check failure and recovery racing the callback. Recovery reloads the service module against the same database. It is not an operating-system crash test. Wallet lifecycle checks separately cover restricted posting during deactivation, rejected admission, reactivation, refunds and retained evidence. Owner isolation includes a 404 for another customer's order. Device checkout and real provider delivery were not tested.

## Regression results

| Newly executed group | Final passing results |
|---|---:|
| Web | 315 |
| Mobile | 141 |
| Backend features including Booking, Café, Smart Access and Wallet | 167 |
| Authentication and sessions | 29 |
| PostgreSQL and related backend group excluding the two rerun files | 37 |
| Café and PayHere PostgreSQL focused rerun | 19 |
| Lifecycle PostgreSQL including Chrome | 26 |
| Persistent Admin acceptance | 1 |
| Mocked retrieval transport and retry tests | 2 |
| Total | 737 |

Final per-suite results, zero remaining failures or skips. The first 56-result mixed group reported 53 passes and three failed results including a parent. Its two affected files account for 19 results and were replaced by their successful rerun. Repeated tests count once. Node counts include parent tests. The prior 730 and Phase 11.1's 700 are historical comparison figures, not additional passes.

## Reassessment

| Requirement | Isolated acceptance | Evidence or gap |
|---|---|---|
| T01 View Top-up History | COMPLETE | Existing owner-scoped history and paging |
| T02 Top Up Wallet | COMPLETE | Request replay and independent callback routing |
| T03 Select Top-up Amount | COMPLETE | Whole-rupee and key rejection cases |
| T04 Initiate PayHere Payment | COMPLETE | Synthetic checkout contract only |
| T05 Process Top-up Payment | PARTIAL | Late capture review and scoped recovery verified. No unattended intake or delivery guarantee for an unavailable gateway |
| T06 Verify Payment Result | COMPLETE | Signature plus matching authoritative retrieval contract, reversed and conflicting evidence rejected in isolation |
| T07 Update Wallet Balance | COMPLETE | Locked owner, one linked posting, rollback and replay |
| T08 Handle Failed Payment | COMPLETE | Confirmed negatives, unresolved reads and delayed failures |
| T09 View Payment Details | PARTIAL | Dedicated Admin detail remains open |
| T10 Manage Payment Records | PARTIAL | Adjacent reporting only |

Equal weight, seven full and three half points. Implementation and isolated acceptance **8.5/10 (85%)**, up from 80% on T06 evidence. No increase for an unattended reconciliation process. Wallet Management retains its separate isolated acceptance.

**GO for Phase 11.3 after approval** for the read-only Admin workspace. **NO-GO for shared Neon activation. NO-GO for production.** Keep the current database unchanged. Require verified matching merchant configuration, external sandbox qualification, owned exception handling, target grant checks and approved deployment/rollback procedures. Do not roll back by deleting review, payment or ledger rows. If verification is unavailable, pause new checkout through approved maintenance procedures and preserve receipts for controlled recovery.
