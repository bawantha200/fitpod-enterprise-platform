# Phase 10.1 — Wallet Management audit

## Decision and scope

**GO for Phase 10.2 read-only Admin implementation after approval. NO-GO for activation or deactivation rollout.** The customer ledger is live code with owner scoping. The Admin menu is a placeholder. The restricted permission catalogue already covers read and update. The deployed Wallet has no lifecycle state, and no payment writer can enforce a freeze today.

Baseline checked before inspection on Rojitha at 86413cb, five commits ahead of origin/Rojitha, 44 existing status entries and empty index. This report is the only intended addition. Evidence is current working-copy source, restricted Neon metadata and isolated tests. No account, ledger or payment rows were sampled on Neon. No gateway or hardware tests.

## Requirements and score

MODULE_03_COMPLETION_AUDIT.md lines 12–20 and 42–54 give the exact IDs, labels and weighting below. The supplied diagram transcription combines Activate / Deactivate Wallet. The audit splits them. No independent original diagram artifact was located. The proposed numbering in the request differs from W6–W9. Status filtering, direct URL detail lookup and a particular audit format are design considerations, not additional scored requirements. See also backend/docs/phase-06-3-customer-checklist.md:35–49 and phase-06-7-cafe-demo.md:9 for prior testing context.

C = COMPLETE, P = PARTIAL, M = MISSING, U = IMPLEMENTED BUT UNVERIFIED, — = NOT APPLICABLE. C means a working principal path with relevant automated evidence under the prior rubric. It does not imply device certification. Security describes the control relevant to that row. Evidence IDs reference the paths and lines below.

| Original requirement | Web | Mobile | Admin | Backend | Database | Security | Test evidence | Final | Remaining work |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| W1 View Wallet Balance | C | C | — | C | C | C | B1, W, M, T1–3 | C | Confirm account switching on device |
| W2 View Wallet Details | P | P | — | P | P | C | B1, W, M, T1 indirect | P | Real state and metadata parity |
| W3 View Wallet Transaction History | C | C | — | C | C | C | B2, W, M, T1–3 | C | Exercise long lists interactively |
| W4 View Transaction Details | C | U | — | C | C | C | B2, W, M, T2–3 | C | Native expansion check with separate accounts |
| W5 Manage Wallet | — | — | M | M | P | P | A, no action tests | M | Working protected management surface |
| W6 Activate Wallet | — | — | M | M | M | P | A, F, none | M | Audited reactivation |
| W7 Deactivate Wallet | — | — | M | M | M | P | A, F, none | M | Atomic freeze policy across writers |
| W8 View Customer Wallets | — | — | M | M | C | P | A, D, none | M | Authorized list and drill-down |
| W9 Search Customer Wallets | — | — | M | M | C | P | A, D, none | M | Bounded live search |

Implementation **3.5/9 = 38.9%**. Verified principal-path score **3.5/9 = 38.9%** under the existing equal-weight rubric, counting tested balance, history and transaction projections and half for the working details subset (balance and currency). Three fully credited rows out of nine (33.3%). Previous score 2.5/9. W3 and W4 each gained half for real pagination and expandable details. A separate GET by transaction ID is optional because the owner-scoped pages supply the details. W2 follows the earlier incomplete-state interpretation, since the label alone does not specify fields. W4 automated evidence covers data behind the view, not a native tap. No full cross-device acceptance percentage was measured. No points for top-ups, other payments, menus or simulated Admin data.

## Customer architecture

**B1** backend/src/app.js:224 mounts /api/wallet. Under backend/src/modules/payments, routes/walletRoutes.js:11–17 applies requireCustomerAuth and requireFinancialAvailability to GET /, GET /transactions, POST /topups and GET /topups/:orderId. Financial maintenance is global availability, not a wallet freeze. controllers/walletController.js:15–28,56–83,129–135,193–195 resolves req.user.id against a nondeleted user, scopes reads and validates top-up requests. repositories/walletRepository.js:202–212 joins profiles through user_id. A missing balance now yields null rather than fabricated zero. The controller separately reads walletId, updatedAt and optional JSON status, returns LKR and a fresh request key. Two reads can see different snapshots. Combine before relying on freshness for status display. Customer provisioning creates a wallet in backend/src/modules/customer-identity/services/customerProvisioning.js:27.

**B2** repositories/walletHistory.js:16–84 uses page=1 or cursor. Both ledger and attempts are customer scoped, including the left join on payment ownership. Stable descending microsecond creation time and textual ID, up to 100 per page, parameterized kind, method, status, Colombo date bounds and substring search up to 120 characters. References include transaction, merchant, gateway, booking and Café identifiers. The legacy limit-only endpoint remains bounded to 100 (walletRepository.js:215–244). The paged response omits running balance, so clients should omit it when unavailable. Posted entries and card activity are distinct. Booking refund classification depends on description text, a maintenance risk if wording changes. Prefer existing linked refund evidence in future maintenance.

**W** web-app/src/customer/routes.jsx:64–67 registers /wallet and /wallet/history (separate PaymentHistory). Under features/wallet, services/walletService.js:4–10, services/pages.js:5–21 and viewmodels/useWalletViewModel.js:18–53 fetch balance and activity independently, discard stale revisions, react to visibility and page restoration and distinguish missing funds from ledger failure. views/pages/WalletPage.jsx:26–48,66–74,120–177,186–198 and WalletMobile.jsx:18–36 share details and activity. Initial preview expands to all sequential pages, then filters and pages locally. Repeated cursor guard exists. Large histories increase latency and memory. models/activity.js:3–56 validates amounts, filters references and dates, distinguishes refunds and card activity. Loading, unavailable, no matches and retry controls exist. Expanded rows show IDs, references, method and booking/order linkage. viewmodels/useTopup.js:108–129 handles verified completion and recovery.

**M** customer-mobile/src/navigation/AppNavigator.js:136–137,267–268 registers Wallet and WalletHistory. viewmodels/useWalletViewModel.js:31–83 loads both endpoints on focus (20 recent), checks balance, currency and recent activity, stores stamp but views/screens/WalletScreen.js:88,142–150,241–248 shows ID and conditional status without the Web timestamp. services/walletService.js:1–12 is a separate balance helper. views/screens/WalletHistoryScreen.js:22–56,114–146,195–229 uses 25-row server pages, revision guard, filters, reference search, retry, empty state and expandable details including refund and receipt links. Both platforms read the same server. Focus/manual refresh is not continuous synchronization.

**Session boundaries.** web-app/src/shared/services/api/apiClient.js:25–36 asks for session revalidation on matching-token 401/403. customer-mobile/src/services/api/apiClient.js:41–53 has LAN-specific revision-bound 401 handling and viewmodels/AuthSessionProvider.js:48 handles rejected restoration. The main native Wallet loader lacks the history screen's explicit stale-response guard. Verify delayed A response after switching to B, logout during pagination, session expiry outside LAN mode and return after cross-client debit/refund. No demonstrated cross-account leak. Reviewed response projections contain no provider secrets, passcodes or authentication tokens. Customer references and amounts are private. Avoid raw payload logs and shared caches. This was not a repository-wide secret certification.

## Admin audit (A)

web-app/src/admin/layout/adminMenu.js:65 links /admin/wallets. auth/adminPermissions.js:3–6,30,52 checks admin.wallets.read. routes.jsx:54–65 resolves to ComingSoonPage. features/user-management/models/userManagementModel.js:12–71 and views/pages/UserManagementPage.jsx:333–335 display local sample balances. features/audit-logs/models/auditLogsModel.js:37–82 contains examples. Booking and Café reports do not implement customer wallet management.

backend/src/app.js:211–224 has no Admin Wallet mount. backend/database/catalogues/admin-rbac.phase-02.json:35–36, database/migrations/20261229_admin_rbac.sql:85–86 and docs/admin-rbac-phase-02.md:48–50 reserve both permissions. Restricted read-only queries on permissions, role_permissions and roles confirmed **SUPER_ADMIN only**, both non-operationally assignable. Reuse backend/src/modules/staff/middleware/requireAdminAuth and the guard pattern in routes/administratorAccountsRoutes.js:89–95,199. Menu visibility alone provides no server authorization.

| Capability | Existing UI / endpoint, controller, service, repository | Existing permission to enforce | Missing operation and evidence |
| --- | --- | --- | --- |
| List and search | Placeholder, no API stack | admin.wallets.read | Masked paged wallet/profile read, bounded search |
| Status filter | None | admin.wallets.read | Depends on state, optional |
| Individual details, balance, history | Sample profile only, no Admin API stack | admin.wallets.read | Scoped detail and ledger lookup |
| Activate and deactivate | None | admin.wallets.update | Atomic status transition and audit |
| Status history | Sample audit only, no API stack | Review audit visibility with admin.audit_logs.read | Real status events and restricted lookup |

No Wallet-specific Admin request, audit event or action test was located. No supported Admin endpoint currently allows even an authorized transition. Denial and replay behavior for a future endpoint remain untested.

## Deployed database inventory (D)

Restricted protected shared runtime, TLS verification, BEGIN READ ONLY and rollback. Inspected public PostgreSQL catalogs for columns, constraints, indexes, triggers, effective privileges and function characteristics. No live application writes. Related local sources include backend/migrations/20261202_backfill_customer_wallets.sql, 20261211_allow_wallet_refund_credits.sql, 20261227_cafe_payments.sql:102–135, 20261229_02_payment_cutover.sql and 20261230_cafe_card_refunds.sql. Deployed catalog takes precedence over older fixtures.

Types below use ts for timestamptz, vN for varchar(N), n for numeric, ? for nullable. All IDs and *_id are UUID unless explicitly typed otherwise. Each PK and UNIQUE has a supporting index. Extra indexes listed separately. FKs target id.

| Table | Columns | Keys, checks and additional indexes |
| --- | --- | --- |
| customer_profiles | id, user_id, phone v25?, date_of_birth date?, height and weight n(5,2)?, created_at and updated_at ts | PK id, unique user_id → users with cascade delete, positive dimensions and birth date no later than today. idx_customer_profiles_user also indexes user_id, potentially redundant with unique index. No removal proposed. |
| wallets | id, customer_id, balance n(12,2), created_at and updated_at ts | PK id, unique customer_id → customer_profiles, balance >= 0. No extra index or lifecycle field. |
| wallet_transactions | id, wallet_id, payment_id?, amount n(12,2), transaction_type v20, reference_id?, description text?, created_at ts | PK id, wallet_id → wallets and payment_id → payments, separate indexes on those FKs. Positive TOPUP, DEDUCTION or CREDIT. Polymorphic reference_id has no FK. No universal unique payment_id, as a debit and a refund can share a payment. |
| payments | id, booking_id?, cafe_order_id?, customer_id, payment_type v20, amount n(10,2), payment_gateway v20, gateway_transaction_id v255?, merchant_order_id v255?, status v20, paid_at ts?, created_at ts, cancelled_at ts?, request_key UUID?, payment_expires_at ts? | PK id, FKs to bookings, cafe_orders, customer_profiles and indexes on each plus status. Unique merchant and gateway references. Positive amount, PAYHERE or WALLET. BOOKING and CAFE_ORDER require only corresponding target, TOPUP neither. See below. |
| booking_payment_refunds | id, booking_id, original_payment_id, customer_id, wallet_transaction_id, amount n, currency text, destination text, created_at ts | PK id. FKs to bookings, payments, customer_profiles, wallet_transactions. Original payment and ledger entry individually unique. Positive LKR to FITPOD_WALLET. Additional index (booking_id,customer_id). |
| cafe_card_refunds | payment_id, state text, requested_at ts, checked_at ts?, refund_number text? | PK and FK payment_id → payments, unique refund_number. REFUND_REQUESTED, REFUND_PENDING, REFUND_PROCESSING, REFUND_PROCESSED or REFUND_FAILED. Separate from Wallet credit. |
| audit_logs | id, staff_id?, action v20, target_entity v100?, details text?, created_at ts | PK id, staff_id → staff_profiles SET NULL. LOGIN, CREATE, UPDATE or DELETE. Additional indexes staff_id and created_at. No typed Wallet transition field. |

Payments accept PENDING, SUCCESS, FAILED, CANCELLED and EXPIRED. Cancellation requires timestamp and no paid_at for CANCELLED. A retained cancellation timestamp can coexist with SUCCESS. EXPIRED requires expiry evidence, non-PayHere and no paid_at. Non-null request_key is TOPUP-only with unique payments_customer_request(customer_id,request_key). cafe_one_settlement allows one pending or successful Café attempt per order. guard_payment_lifecycle was the sole non-internal trigger observed across these tables. Never use payments.cancelled_at as a Wallet status or refund timestamp.

### Effective financial privileges

Catalog checks used has_table_privilege and has_column_privilege. S/I/U mean SELECT/INSERT/UPDATE. Brackets restrict columns. Unlisted table operations among those checked lacked a direct grant. Function rights are distinct from table grants.

| Role | Effective scope on inspected tables |
| --- | --- |
| fitpod_shared_runtime | S profiles, wallets, ledger, payments, booking refunds. I profiles, U profiles[updated_at], I wallets[customer_id,balance]. |
| fitpod_booking_v4 | S profiles, wallets, ledger, payments and booking refunds. I wallets[customer_id,balance], U wallets[balance,updated_at], I ledger and booking refunds, U booking refunds[id]. Payments I[booking_id,customer_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at,request_key], U[gateway_transaction_id,status,paid_at]. EXECUTE finish_unsuccessful_topup. |
| fitpod_booking_publisher | S payments. |
| fitpod_cafe_runtime | S profiles[id,user_id,phone]. S card refunds, I[payment_id], U[state,checked_at,refund_number]. EXECUTE cafe_wallet_entry. |
| fitpod_cafe_ledger | S wallets, ledger and payments. I wallets[customer_id,balance], U wallets[balance,updated_at], I ledger[wallet_id,payment_id,amount,transaction_type,reference_id,description], U payments[cancelled_at]. EXECUTE cafe_wallet_entry. |
| fitpod_staff_runtime | No direct S/I/U/DELETE observed on these tables. |

No general DELETE seen for these roles. No direct audit_logs write found for this set. RLS was off on financial tables with observed table grants. Owner isolation depends on application checks and restricted operations. No certification of unrelated administrator identities or all security-definer routines. Review broad ledger INSERT, initial balance and refund id update rights with database owners before tightening. Avoid granting UPDATE on balances to Admin or blanket table writes. Existing privileged audit flows require separate suitability review.

## Financial integrity (F)

| Flow | Current protection and evidence | Effect of missing lifecycle gate |
| --- | --- | --- |
| New top-up | walletController.js:94–135 whole rupees, authenticated owner and UUID. walletRepository.js:141–179 uses Booking pool, customer/key conflict replay with amount and platform checks. Simple LAN additionally serializes pending reuse per customer. | No Wallet state check. Different keys are distinct outside that protection. |
| Pending callback | walletRepository.js:272–339 transitions only pending top-up to success, credits via upsert and inserts ledger in one transaction. Unsuccessful path uses finish_unsuccessful_topup on current schema. | Existing pending funds can settle subject to normal verification. No inactive-wallet branch. Do not assume all terminal late callbacks credit automatically. |
| Individual booking | backend/src/modules/booking/repositories/bookingRepository.js:481 and walletRepository.js:6–27 conditionally deduct against sufficient balance and record payment and ledger under caller transaction. | No active condition. |
| Group | groupWalletWorkflowRepository.js:263 and walletRepository.js:55–90 lock booking and wallets in stable order, check prior evidence and balances, reject partial replay. | No member status check. |
| Café | backend/src/modules/cafe/repositories/cafePaymentRepository.js:16–59 and 20261227_cafe_payments.sql:102–135 lock order and payment, check owner, amount, method, duplicate type and balance. Deployed cafe_wallet_entry is security definer with row locking and ledger operations. | Debit and eligible credits do not consult a lifecycle state. |
| Booking refunds | paidBookingRefundRepository.js:42–62,83–108 checks linked financial evidence and updates balance and ledger with unique refund linkage. | Credit has no status gate. |
| Café refunds | The same Café function requires cancelled/rejected and successful payment evidence and protects against duplicate credits. Card refund lifecycle is separate. | Preserve original-method rules and existing exceptional policies. |

There are no actual disabled, suspended or inactive Wallet states to test. User disablement and financial maintenance are separate controls. Neither balance preservation across reactivation nor synchronization of a status change with checkout exists today. Existing payment replay controls are not Admin idempotency controls. No live balance-to-ledger reconciliation was attempted.

## Automated evidence

All 86 selected Node tests passed with zero skipped or failed. Test processes used synthetic configuration, loopback-only fallback and disabled Neon regression mode. PostgreSQL suites used disposable databases. Counts include Node subtests as reported.

| Evidence | Executed under each package with node --test | Result |
| --- | --- | --- |
| T1 backend, serial, unit and disposable PostgreSQL combined | tests/groupWallet.test.js, tests/walletPayhere.test.js, tests/paidBookingCancellation.test.js, tests/payhereSettlement.postgres.test.js, tests/cafePayment.postgres.test.js | 35/35 |
| T2 web-app, model tests | tests/walletActivity.test.js, tests/walletTopup.test.js, tests/paymentHistory.test.js | 17/17 |
| T3 customer-mobile, mocked service and bindings | test/trackB2.test.cjs, tests/screenBindings.test.js, tests/paidBookingCancellation.test.js | 34/34 |

T1 groupWallet:38–68,144–181 covers locks, replay and scoped ledger. payhereSettlement.postgres:281–380 covers linked refunds, concurrent top-up key reuse, history filters and owner isolation. cafePayment.postgres:50–80,110–126 covers denied writes, cursor and refunds. T2 walletActivity:11–40 tests malformed balances, credit classification, filtering and unexpected fields. T3 trackB2:356–406 and screenBindings:34–50 exercise authenticated balance helper and navigation. Browser assertion web-app/tests/customerLayout.browser.mjs:292–309 was inspected only. The earlier 651 baseline was not rerun. No current interactive Admin, browser, physical Mobile, PayHere or live payment evidence.

## Prioritized implementation roadmap

Proposals below require approval. The original nine labels specify no detailed policy for in-flight money.

1. **W8, W9 and read portion of W5.** Reuse web-app/src/admin/routes.jsx, adminMenu.js and adminPermissions.js. Add a focused Admin Wallet feature and a server router/controller/service/repository under backend/src/modules/payments mounted in app.js. Require verified Admin session and admin.wallets.read on every operation. Use explicit masked fields, bounded parameterized search and stable pagination. Support wallet ID and approved customer identifiers. Keep customer API owner scope intact. No expected schema migration or customer UI work. Review indexing only after query plans. Admin and privacy owner approval. Test unauthorized, wrong role, direct ID access, empty, paging and search abuse.
2. **W5–W7 policy and persistence.** Agree with finance, database, Booking, Café and Admin owners on ACTIVE/INACTIVE semantics and existing-row initialization. A durable state is necessary. Prefer one constrained wallets.status field after review. No separate account table or payments changes. Verify audit_logs suitability for immutable actor, reason, target, old/new state, timestamp and correlation before adding storage. Require narrow transactional update and audit rights. Reuse admin.wallets.update, existing session and mutation protections. Test stale state, duplicate requests, concurrent transitions and audit failure rollback. No enabled UI yet.
3. **W6–W7 enforcement before exposing controls.** Proposed policy blocks fresh debits and top-up initiation while inactive. Preserve owner reads, existing balances, history, verified pending settlement and legitimate refunds. Serialize status changes and all writers on the same wallet rows in consistent order, recheck under lock including all group members, keep replay and reconciliation available. Update walletRepository, booking and group repositories and reviewed cafe_wallet_entry SQL. Plan function migration and least-privilege grants with owners. Test both race orders, rollback, group atomicity, pending callbacks, exactly-once credits and reactivation on disposable PostgreSQL. Require all writers deployed before enabling the Admin action.
4. **W2, W5–W7 presentation and acceptance.** Return a coherent balance/state snapshot through walletController, reuse WalletPage, WalletMobile, native WalletScreen and both viewmodels. Display server state and updated time, disable disallowed new actions with explanation and preserve refund/history visibility. Add Admin confirmation, reason and restricted change history. No further migration expected if step 2 meets audit needs. Verify Web and physical Android session changes, offline recovery, long histories and Admin permission denial. Obtain release approval after cross-module regression.

No rebuild of W1, W3 or W4 proposed. Stop here pending Phase 10.2 approval.
