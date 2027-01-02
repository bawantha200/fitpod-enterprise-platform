# Phase 10.2 — Read-only Admin Wallet Management

## Scope and decision

Rojitha at 86413cb, five unpublished commits, 45 pre-existing status entries including the Phase 10.1 report. The existing /admin/wallets menu now opens the real customer wallet directory in the Admin shell. W8 and W9 have database-backed principal paths. W5 has read-only inspection. W6 and W7 remain out of scope. No schema, permission, financial writer, customer, credential or Smart Access changes.

User Management still uses sample customers with identifiers such as CU-prefixed strings. They have no authoritative customer UUID mapping. Removed their five sample balances and replaced the balance field with a permission-gated directory link. No automatic lookup by name or email, no extra request when opening a sample profile. Do not bind a real balance to a sample profile. A future verified profile link needs a trusted customer ID from the User Management owner.

## Files changed

- backend/src/app.js mounts the existing shared pool under the general API rate limiter.
- backend/src/modules/payments/routes/adminWalletRoutes.js applies session, role, permissions, request validation, response and error controls.
- backend/src/modules/payments/repositories/adminWalletRepository.js contains parameterized SELECTs for actual wallets, counts and posted ledger rows.
- backend/tests/adminWallet.postgres.test.js runs the HTTP router and real authorization middleware with synthetic signed sessions, fixture identity/revocation repositories and a read-only PostgreSQL role.
- web-app/src/admin/routes.jsx registers the page.
- web-app/src/admin/features/wallet-management/WalletManagementPage.jsx uses the Admin session, existing abortable booking resource hook, pagination controls, expandable transaction details and Admin theme.
- web-app/src/admin/features/wallet-management/walletApi.js uses session.request and formats only valid decimal balances.
- web-app/src/admin/features/user-management/models/userManagementModel.js and views/pages/UserManagementPage.jsx remove misleading amounts and gate navigation.
- web-app/tests/adminWallet.test.js covers effective permissions, removing sample balances, money formatting and request scoping.
- backend/docs/phase-10-2-admin-wallet-readonly.md is this report.

## API contract

Admin session required. Responses use { success, message, data } with no-store. No mutation routes. Standard Admin authentication uses the existing session verifier, admin.portal.access, admin.portal.full_access and admin.wallets.read. The verified role must be SUPER_ADMIN because legacy ADMIN sessions receive synthetic full grants. No changes to admin.wallets.update or operational assignment. Admin controls are enforced independently of the menu. The UI permission check uses the same role and grants.

| GET endpoint | Request | Successful data |
| --- | --- | --- |
| /api/admin/wallets | Optional search, limit, cursor | { items: Wallet[], nextCursor: UUID or null } ordered by wallet ID ascending |
| /api/admin/wallets/:id | Wallet UUID, no query keys | Wallet plus transactionCount as decimal integer text |
| /api/admin/wallets/:id/transactions | Wallet UUID, optional limit and cursor | { items: Entry[], nextCursor: UUID or null } ordered by creation time then ledger UUID descending |

Wallet fields are id, customerId (customer_profiles.id), name, email, balance, createdAt and updatedAt. Entry fields are id, createdAt, amount, type, kind, referenceId, paymentReference (merchant order), bookingId and cafeOrderId. Nullable references are unavailable. Numeric amounts are exact PostgreSQL decimal strings in LKR. Timestamps serialize as ISO instants and display in Colombo time. No invented lifecycle status, arbitrary descriptions, gateway payload, customer password material or card details.

Search is trimmed, max 120 characters, case-insensitive literal name/email substring or exact canonical wallet/customer UUID. Empty search lists wallets. Invalid identifier text in search remains literal. Paths and cursors require UUID syntax. Page size defaults to 20 with allowed range 1–50. Request another page with the previous nextCursor and the same search. The UI resets pagination on submitted search and maintains a stack for Previous. A ledger cursor must belong to the selected wallet. Each page is one statement snapshot. A changing directory is not a frozen export.

400 invalid parameters or foreign history cursor, 401 invalid session, 403 insufficient access, 404 missing wallet, 503 unavailable query. An existing wallet without entries returns an empty page. An unavailable balance never becomes zero. Avoid retaining search terms in proxy logs because they can contain names or email addresses.

## Integrity and access

The ledger drives the transaction list. Pending attempts and direct card payments do not create Wallet activity merely by existing. TOPUP, DEDUCTION and CREDIT are shown with booking, Café, refund or ordinary entry context. Booking refund credits can have a null payment_id. Resolve original references through booking_payment_refunds by ledger entry, matching owner, amount and booking, and restrict payment joins to that owner. Do not infer refunds solely from a credit. Transaction details expand from each returned row without another request.

A protected Neon metadata-only read under fitpod_shared_runtime confirmed SELECT on required users (id, name, email), customer_profiles (id, user_id), wallets, wallet_transactions, payments and booking_payment_refunds columns. Read-only transaction rolled back. No production customer rows read and no grant or migration required. No activity against PayHere, Tuya or persistent demos.

## Verification

| Evidence | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Existing backend serial suite including Admin RBAC, access startup, customer, disposable PostgreSQL settlement, Café and access repositories/workers | 45 | 0 | 0 |
| Existing backend feature suites including Smart Access, mocked Tuya, Booking, group settlement, cancellation, Wallet and Café | 167 | 0 | 0 |
| New Admin Wallet HTTP and disposable PostgreSQL tests, final run including parent | 6 | 0 | 0 |
| Web Node suite including 3 new Admin Wallet tests | 313 | 0 | 0 |
| Customer Mobile Node suite including trackB2 | 136 | 0 | 0 |
| Total | 667 | 0 | 0 |

Includes the previous 651 baseline, seven additional existing Admin RBAC tests and nine new results. No duplicate credit for earlier iterations. The baseline ran alongside implementation. New HTTP tests mount the finished router directly. Disposable PostgreSQL test data covered equal timestamps, pagination, all four search fields, literal wildcards and SQL-like inputs, linked Booking and Café refunds, missing and empty wallets, authorization, a foreign cursor, unsupported mutations, database errors and unchanged wallet, ledger and payment snapshots. The fixture uses a SELECT-only role and read-only transactions. Auth tests use the real verifier with synthetic claims and mocked identity lookups. These are not production login tests.

Web production build passed. Targeted ESLint passed for Wallet Management, User Management page, Admin routes and new Web tests. Node syntax checks and tracked diff whitespace checks passed.

Headless Chrome used the actual Admin route tree and layout with mocked session transport, synthetic data and isolated profiles at 320, 360, 390, 430, 768, 1024 and 1440 CSS pixels. List, wallet selection, expanded transaction, horizontal overflow checks, next/previous, search, failure, retry, empty result and technical Admin denial with zero requests passed. The Users profile check tested withheld Wallet permission at 320–430 and authorized navigation at 768–1440. Two desktop frames initially did not report and passed on a dedicated rerun. Opening a profile made no balance request. Authorized navigation made one directory request.

## Acceptance and limits

GO for review of the read-only feature. Before deployment, sign in with authorized and unauthorized Admin sessions in an approved environment, confirm /admin/wallets, compare a known synthetic balance and linked entries, verify the Users link and confirm permission revocation. No live interactive Admin login or financial reconciliation was attempted. A new wallet inserted while paging by UUID may require restarting at page one. Substring searches may require performance review at scale. Keep lifecycle policy, state storage, transition auditing and enforcement across financial writers for a separately approved phase.
