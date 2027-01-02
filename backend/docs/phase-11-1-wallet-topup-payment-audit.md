# Phase 11.1 — Wallet Top-up and Payment Management

## Executive summary

Rojitha, HEAD 86413cb, five unpublished commits. Isolated tests and restricted Neon metadata reads only. The normal top-up and single-credit path exists on both clients. The highest priority gaps are incomplete gateway identity and late settlement handling, then the missing Admin payment workspace. No change to the separate Phase 10 Wallet score.

## Original scope and score

MODULE_03_COMPLETION_AUDIT.md:12–21,56–69 supplies the IDs, original wording and equal-weight rule. Actor assignments follow the supplied Module 03 diagram transcription. Customer initiates the flow. PayHere Payment Gateway participates in processing and verification. Balance update and failure handling are included or extended system behavior with no additional independent actor. Admin owns the original payment detail and management cases. Customer detail is also evaluated. The diagram image itself was unavailable.

C = COMPLETE, P = PARTIAL, M = MISSING, U = IMPLEMENTED BUT UNVERIFIED, B = BLOCKED, – = NOT APPLICABLE. Cells describe each surface's own role. The last column scores the whole requirement. References resolve below. Principal path with a passing check earns 1, working subset 0.5, missing 0. An implemented but unverified path earns implementation credit only. Scores cover isolated scope, not live gateway certification.

| Original requirement | Actor | Backend | DB | Web | Mobile | Admin | Security and test evidence | Remaining work | Score |
|---|---|---|---|---|---|---|---|---|---|
| T01 View Top-up History | Customer | C | C | C | C | – | H, W, M, P341 owner-scoped cursor history | Test historical nonstandard references separately | 1 |
| T02 Top Up Wallet | Customer | C | C | C | C | – | R, W, M, P341/412 UUID replay and ownership | Device and external qualification | 1 |
| T03 Select Top-up Amount | Customer | C | C | C | C | – | R, W, M, P467 whole-rupee bounds | DB only enforces positivity, app enforces product rules | 1 |
| T04 Initiate PayHere Payment | Customer | C | C | C | C | – | G, R, W, M, P412 server hash and restricted handoff | Merchant and installed SDK acceptance | 1 |
| T05 Process Top-up Payment | PayHere Payment Gateway | P | P | – | – | – | G, S, P383 valid, duplicate and negative callbacks | Reconcile terminal conflicts and missed notifications | 0.5 |
| T06 Verify Payment Result | PayHere Payment Gateway | P | P | C | C | – | G, S, P383, W, M authenticated reads and signature | Ordinary path lacks independent gateway ID assurance | 0.5 |
| T07 Update Wallet Balance | Customer via successful processing | C | C | C | C | – | S, L, P341 conditional credit and rollback | Deployment qualification of lifecycle controls | 1 |
| T08 Handle Failed Payment | Customer via processing | C | C | C | C | – | R, G, W, M, P365/405 confirmed negatives and safe unresolved state | Long-running pending resolution tracked under T05 | 1 |
| T09 View Payment Details | Admin, also Customer evidence | P | C | C | C | P | H, W, M, A posted references and receipts | Admin lookup across all states missing | 0.5 |
| T10 Manage Payment Records | Admin | P | C | – | – | P | A, L protected ledger inspection only | Dedicated route, API, review and permission tests missing | 0.5 |

**Implementation 8/10 (80%). Isolated functional acceptance 8/10 (80%).** Six complete and four partial. T10 retains only the prior audit's subset credit for existing report and record inspection. Dedicated payment management is missing. T05 and T06 are stricter than the former happy-path assessment because the requested audit explicitly covers late notifications and gateway identity. The previous 70% is historical. No unrelated Wallet, Booking or Café requirement enters the denominator. Shared activation and production readiness are BLOCKED, with no percentage inferred from these scores.

## Backend and PayHere evidence

Paths R, G, S, H and L are relative to backend/src/modules/payments.

- **R** routes/walletRoutes.js:10–20, controllers/walletController.js:77–104,134–175,196–226 and repositories/walletRepository.js:106–110,139–191. Authenticated POST /api/wallet/topups checks whole LKR 1–1,000,000, generates WB or WT merchant reference and accepts a UUID-shaped request key. This is a user-selected deposit, so the server validates the amount and binds checkout to the stored attempt. Same customer/key reuses the winner. Conflicting amount or platform returns 409. Replays do not reissue checkout. Simple LAN adds customer advisory locking and pending lookup. Different keys outside that profile can represent distinct attempts. GET /api/wallet/topups/:orderId also resolves request keys and checks ownership. Another customer sees 404.
- **G** services/payhereService.js:57–95, controllers/walletController.js:239–310, services/holdPayhereNotification.js:5–26. POST /api/wallet/payhere/notify verifies the platform-specific signature and merchant, routes Booking separately, rejects unknown top-ups and checks amount and LKR. Pending stays pending. Negative codes -1 and -2/-3 use cancellation and failure respectively for pending rows. No automatic reversal of posted money was established. Maintenance uses a separate guarded sandbox hold path. The signed input excludes payment_id. A valid signature does not independently authenticate that field.
- **S** repositories/walletRepository.js:281–356. Ordinary success conditionally changes PENDING to SUCCESS, updates the Wallet and inserts the linked TOPUP ledger row inside one transaction. No client signal credits funds. Rollback protects against partial posting. Concurrent duplicates cannot both win. Unique gateway IDs reject reuse of non-null values, but ordinary settlement has no equivalent of the lab's explicit reference check. A missing gateway ID may pass this layer. This is a static risk, not a reproduced production incident.
- **Critical reconciliation gap.** A matching success after FAILED or CANCELLED can affect zero rows and still receive HTTP 200. The controller does not distinguish a genuine replay from an unresolved late capture. The deployed trigger permits some late successes but the ordinary application predicate does not. Local status polling cannot recover a notification that never arrived. No general automatic top-up gateway retrieval worker was identified. Do not infer that old pending orders failed, resubmit them or change their history.

## Database evidence

Restricted fitpod_booking_v4 connection, explicit BEGIN READ ONLY with transaction_read_only on. Catalog reads only. No financial rows inspected. Current public columns:

- wallets — id, customer_id, balance, created_at, updated_at.
- wallet_transactions — id, wallet_id, payment_id, amount, transaction_type, reference_id, description, created_at.
- payments — id, booking_id, cafe_order_id, customer_id, payment_type, amount, payment_gateway, gateway_transaction_id, merchant_order_id, status, paid_at, created_at, cancelled_at, request_key, payment_expires_at.
- payhere_payment_review — payment_id, event, received_at. record_payhere_payment_review exists. Booking lacks table-wide SELECT. No ordinary Wallet call to this routine found. No separate public top-up request table found. LKR is an application contract.

Primary keys, unique Wallet customer, customer/Booking/Café payment FKs, Wallet customer FK and ledger Wallet/payment FKs exist. Balance, ledger amount/type and payment amount, method, type, status and evidence checks exist. Unique merchant and gateway references plus partial payments_customer_request(customer_id,request_key) for non-null keys. Non-null request keys are scoped to TOPUP. The ledger payment index is nonunique. Exactly-once posting relies on the payment transition. Other indexes cover ledger Wallet and payments customer, Booking, Café and status. No new global ledger uniqueness constraint is justified.

Deployed status values are PENDING, SUCCESS, FAILED, CANCELLED and EXPIRED. guard_payment_lifecycle runs before insert or status update, checks review evidence and disallows the generic expiry path for PAYHERE. finish_unsuccessful_topup(text,boolean) is security-definer and updates pending PayHere top-ups only, with CANCELLED and cancelled_at or FAILED. Legacy FAILED plus cancellation evidence is still interpreted by the reader. Do not introduce module-specific columns.

Effective column checks found both restricted roles can read all three projections. fitpod_shared_runtime can insert Wallet customer_id and balance but cannot execute the unsuccessful-top-up routine. fitpod_booking_v4 can execute it, insert the nine payment fields booking_id, customer_id, payment_type, amount, payment_gateway, merchant_order_id, status, paid_at, request_key and update gateway_transaction_id, status and paid_at. It can insert Wallet customer_id and balance, update balance and updated_at, and insert ledger fields. Neither role had table-wide DELETE. These are catalog checks, not live write tests or proof of every inherited restriction.

**L** services/walletLifecycle.js:11–64, repositories/walletRepository.js:173–187,284–332, backend/tests/fixtures/walletEnforcement.js:202–290 and walletAdminLifecycle.js:46–91. Test-only activation locks the Wallet against concurrent deactivation, denies inactive creation, retains observations before settlement and checks receipt conflicts. Existing captured funds can post once while inactive. Reactivation changes status without replaying credit. Prior balance, history and activation evidence is retained in phase-10-6-2-admin-wallet-final-acceptance.md. Neon has no wallets.status. Lab guards and recovery evidence are not deployed controls.

## Customer Web and Mobile

**H** backend/src/modules/payments/repositories/walletHistory.js:16–82. The authenticated page=1/cursor path joins owner-scoped ledger entries with non-successful top-up attempts, keeping pending entries separate from posted money. The older limit-only path in walletRepository.js:228–270 is not a complete attempt feed. Filtered date boundaries use Colombo time. A successful payment without its expected ledger row would not be independently visible through this union.

**W** web-app/src/customer/features/:

- wallet/models/topup.js:3–4,35–49 and wallet/viewmodels/useTopup.js:39–115,144–237. Presets 500, 1000, 2000, 5000, 10000 and custom integer entry. The browser stores customer-scoped creation evidence before POST, checks unresolved creation by key and offers explicit same-key retry following the expected missing-attempt result. Busy and storage checks reduce duplicate launches. A redirect only triggers lookup. Polling is bounded. Timeout or an inaccessible result cannot prove failure. Paid status refreshes the Wallet. Recheck account changes with multiple tabs under real session expiry.
- wallet/views/pages/WalletPage.jsx:67–102 shows inactive restrictions and a top-up receipt. wallet/services/pages.js:5–21, payment/services/history.js:1–4, payment/models/history.js:6–65 and payment/views/PaymentHistory.jsx:15–43,74–87 load projected pages and display detail. The 100-row projection applies per page. Paging continues by cursor. Only recognized WB/WT orders qualify and successful credits also rely on the expected description. Imported or renamed historical references may be excluded. The visible history reference is not necessarily a gateway transaction ID.

**M** customer-mobile/src/:

- viewmodels/useWalletViewModel.js:8,93–135 and useReviewPaymentViewModel.js:28–86, features/payments/walletAttempt.js:12–111. Same presets and whole-rupee submission rule. AsyncStorage scopes the saved attempt to a user. Recovery reads by key or order, rechecks user and amount, and treats SDK dismissal or failure as requiring verification. Simple LAN checks existing pending work. No new charge on focus. The in-flight promise is module-wide. Qualify rapid account switches and expired sessions during checkout before release.
- views/screens/WalletHistoryScreen.js:22–44,113–140,156–228 requests 25-row pages and exposes filters, status and reference details. PaymentSuccessScreen.js:28–45,102–137 re-fetches a matching paid WT order before rendering amount, updated balance and receipt evidence. No physical payment, offline restart or installed SDK run in this audit. Confirmed negative outcomes allow a fresh attempt. Unknown results remain pending. Do not infer expiry from elapsed time.

## Admin Payment Management

**A** web-app/src/admin/layout/adminMenu.js:64, auth/adminPermissions.js:29 and routes.jsx:46–67. Payments & Refunds has a menu mapping but no registered record workspace. The wildcard displays ComingSoonPage. backend/database/catalogues/admin-rbac.phase-02.json:33–36 contains admin.payments.read and admin.payments.refund separately from Wallet grants. Verify frontend permission normalization against actual backend grants. No new permission or implicit refund authority is justified.

backend/src/modules/payments/routes/adminWalletRoutes.js:35–72 and repositories/adminWalletRepository.js:43–64 expose protected Wallet drill-down with posted transaction links, including top-ups. Café reports cover a separate domain. No general payment list, cross-customer reference search, method/status filters, pending/failed queue or standalone all-state detail API and screen were found. Direct payment portal acceptance is therefore unavailable. Existing Admin tests cover adjacent controls only.

Original requirements call for managing records and viewing details. A read-only record list with scoped detail is the minimum safe next increment. Search, filters and cross-references make it usable. Export, operator reconciliation actions and manual intervention are separate product decisions. Do not add manual credit or arbitrary status editing.

## Automated evidence

**P** backend/tests/payhereSettlement.postgres.test.js:341–381 covers concurrent creation, pending visibility, simultaneous duplicate callbacks, cancellation and paging. Lines 383–411 test Web and Mobile credit and negatives. Lines 412–501 cover independent developer callbacks, failed input and ownership. Booking and Café regression results were included. Other anchors are web-app/tests/walletTopup.test.js:15–60, paymentHistory.test.js:14–62, customer-mobile/tests/mobileArchitecture.test.js:109–129 and lanDevelopment.test.cjs:46–76.

| Newly executed | Pass | Fail | Skip |
|---|---:|---:|---:|
| Backend feature and mocked gateway suites | 167 | 0 | 0 |
| Mixed restricted PostgreSQL, RBAC, payment, access and backend checks | 51 | 0 | 0 |
| Wallet lifecycle PostgreSQL including isolated HTTPS Chrome | 26 | 0 | 0 |
| Web Node suites | 315 | 0 | 0 |
| Mobile Node suites | 141 | 0 | 0 |
| Distinct reported results | 700 | 0 | 0 |

The initial 25-case lifecycle run is included once in the 26-case rerun. Counts use Node test runner totals including suite parents. The previous 730 passes remain retained evidence only. The extra 29 authentication checks and persistent Admin acceptance case from Phase 10.6.2 were not rerun. Connected Chrome tested Wallet lifecycle, not an unavailable Admin payments screen. No external checkout, physical Android, provider calls, shared migrations or historical record changes.

## Recommended sequence and decision

1. **Priority 0 — reconcile financial evidence.** Define durable receipt and review handling with the database owner before changing settlement. Verify absent, conflicting and reused references, late success after negative notification, callback loss, restart and rollback. Preserve a verified capture for reconciliation, avoid a second charge, and require authoritative identity matching before releasing ambiguous credit. Review deployed payhere_payment_review and its writer before proposing new storage. Never deploy disposable wallet_lab SQL.
2. **Priority 1 — Admin read-only records.** Reuse admin.payments.read with server-side enforcement, limited projections, stable paging, search and detail across all states. Test denied roles, stale sessions and direct endpoints. Keep refund authority separate.
3. **Priority 2 — client acceptance.** Test cross-account interruption, reload after lost creation response, alternate historical references, receipt parity and authenticated recovery on installed Android and Web. Require separate authorization for PayHere Sandbox. Keep real funds disabled.
4. **Priority 3 — deployment review.** Validate runtime permissions and recovery against an isolated copy of the catalog design including the deployed trigger. Obtain approval for any lifecycle promotion and migration. No missing generic payments column or additional request table has been established. A read-only Admin workspace may require a restricted projection or grant after owner review.

**GO for Phase 11.2 planning and implementation after explicit approval. NO-GO for shared activation or production deployment.** This audit makes no application changes.
