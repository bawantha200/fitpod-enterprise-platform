# Phase 11.3 — Read-only Admin Payment Management

## Scope and decisions

Rojitha at 86413cb, five commits ahead of the locally recorded upstream. No publication assumed. The Phase 11.1 audit found a menu and permission mapping but a wildcard ComingSoonPage. Phase 11.2 introduced scoped verification and review. Phase 10.6 Wallet qualification and deployment restrictions remain separate. This phase adds inspection only. No payment reconciliation, status edits, credits, cancellation, provider requests, refunds or payment deletion. No customer application changes.

## Authorization and API

The existing Payments & Refunds link now opens /admin/payments. The Admin session provider, route guard, request client, booking resource hook and Wallet money formatting are reused. The server checks the authenticated Admin session, portal full access, portal access, admin.payments.read and SUPER_ADMIN. The role check excludes legacy synthetic grants. The grant covers shared payment records across the three modules. This does not grant access to a Booking, Café or customer account API. No new permissions. admin.payments.refund confers no control here.

Read-only catalog queries and a restricted shared-runtime role/permission lookup confirmed only SUPER_ADMIN holds both payment grants. The Booking role refused RBAC inspection (42501). The protected Admin catalogue and existing role guards are unchanged. No staff identities were retrieved.

- GET /api/admin/payments accepts search (120 characters), module (TOPUP, BOOKING, CAFE_ORDER), method (PAYHERE, WALLET), status (PENDING, SUCCESS, FAILED, CANCELLED, EXPIRED), from and to (inclusive Colombo creation dates), limit (default 20, range 1–50) and cursor (last payment UUID).
- GET /api/admin/payments/:id requires a UUID and no query parameters. Missing authorized record returns 404. Invalid input returns 400. Authentication and authorization failures return 401 or 403. Data failures return a generic 503. Responses use private, no-store.
- Literal parameterized substring search covers payment ID, merchant reference, gateway reference, customer name and email. Sort by creation timestamp and UUID descending. Cursor lookup keeps database timestamp precision. Results are live pages, not a fixed snapshot across concurrent changes.
- The page has list, details, loading, empty, error, retry, clear, previous and next controls. No unverified metrics. Amounts use the existing LKR-only contract. The payments table does not have a currency column. Revisit currency sourcing before supporting another currency.

## Database and evidence

The reader joins payments to customer_profiles and users, selecting name and email only for identity. The top-up reference is its merchant order. Booking and Café IDs come from the existing payment relationship. The detail query restricts linked ledger IDs to the same customer and payment, returning at most ten. Booking refund amount sums records matching original payment, customer and booking. No new payment columns or duplicated financial records.

The deployed shared role has the required base reads, including booking_payment_refunds. It lacks SELECT on payhere_payment_review (payment_id, event, received_at), cafe_card_refunds (payment_id, state, checked_at) and cafe_order_finance (order_id, payment_id, payment_status, refunded_at). The optional owner-review file backend/database/proposals/admin_payment_evidence.sql exposes a security-barrier view with flags, timestamps and refund state only. It grants only SELECT on that view to fitpod_shared_runtime. No raw provider data, refund number or new direct grants on underlying tables. It was exercised only in the synthetic database. The database owner must verify underlying view access and approve the exact projection. No live schema or permission change.

Without the view the base workspace still loads and shows unavailable review information. A review event is displayed separately from the original payment status. CHARGEBACK and LATE_SUCCESS do not certify reversal, credit or resolution. Review receipt time is not verification time. No recorded verification timestamp, verified-by field, error text or resolution state was inferred. A stored SUCCESS alone does not assert independent verification. Café card lifecycle is displayed separately from original payment evidence. No missing amount becomes zero. No review resolution is available.

## Changed files

- backend/src/app.js, backend/src/modules/payments/routes/adminPaymentRoutes.js and repositories/adminPaymentRepository.js under the same module
- backend/database/proposals/admin_payment_evidence.sql
- web-app/src/admin/routes.jsx and web-app/src/admin/features/payment-management/PaymentManagementPage.jsx
- backend/tests/adminPayment.test.js and backend/tests/fixtures/adminPaymentAcceptance.js
- backend/tests/fixtures/adminWalletAcceptance.js, adminWalletEntry.jsx and walletBrowser.js in the same fixtures directory
- backend/docs/phase-11-3-admin-payment-management.md

## Verification method

The route security test uses synthetic signed sessions and controlled identity results. It checks expiry, revocation, the absence of read authority even with refund permission and denial of mutation methods. Protected database grants were never removed for testing. The connected fixture uses actual Admin browser-v1 login, session services, React routes in MemoryRouter, HTTPS and disposable PostgreSQL with synthetic identities. SET ROLE selects the shared reader. Payment reads use default_transaction_read_only=on. The fixture checks missing-view fallback, refusal of direct restricted reads, SELECT-only view access, projection, literal search including SQL-looking input, traversal of all 27 records without overlap at page size seven, ledger link, Booking partial refund, Café card refund and a late review. The synthetic Café finance relation models the relevant output columns, not the entire operational view definition.

The connected checks introduce an intentional delay and one test-only database error to exercise loading and retry. The existing Admin Wallet regression independently changes the disposable Wallet status, restarts PostgreSQL and restores the original status. Its financial comparison excludes that status and includes balances, transactions, payments, review records and Booking and card refunds. No historical or persistent demo records are involved.

## Executed results

The first width assertion incorrectly treated a negative width difference as overflow. The final test checks positive excess over client width for the scrolling element, body and workspace. A navigation timeout was addressed by separating mount and initial-read waits and extending the bounded fixture wait. No production timeout or permission was changed.

Connected Chrome passed navigation, pagination, search by name and gateway ID, combined module/method/status and Colombo date filters, late review detail, Café refund label, loading, injected 503, retry and empty state. List and details each measured zero horizontal overflow at 320, 360, 390, 430, 768, 1024 and 1440 CSS pixels. Anonymous and customer requests returned 401, System Admin 403, revoked Super Admin 401, malformed requests 400 and unknown detail 404. The successful authenticated responses passed the sensitive-field check. Both financial snapshot comparisons passed across the original lifecycle rounds and database restart.

| Newly executed suite | Passing |
|---|---:|
| Backend PostgreSQL and related regressions including RBAC, Booking, Café, Smart Access | 56 |
| Backend features | 167 |
| Authentication and sessions | 29 |
| Retrieval with mocked transport | 2 |
| Lifecycle with isolated Chrome | 26 |
| Extended persistent Admin connected test | 1 |
| New payment route security test | 1 |
| Web | 315 |
| Mobile | 141 |
| Total | 738 |

Final runs had zero failures and skips. Includes Node parent results. The prior 737 baseline was rerun, not added a second time. Connected payment assertions extend one existing test. Web production build, targeted ESLint on the page and route, and Git whitespace checks passed. No physical Android, PayHere or Tuya operations.

## Original requirements reassessed

The WT numbering below follows the Phase 11 brief order. For example WT8 corresponds to T05 of MODULE_03_COMPLETION_AUDIT.md.

| Requirement | Isolated result | Basis |
|---|---|---|
| WT1 View Top-up History | COMPLETE | Existing customer paging and history |
| WT2 Top Up Wallet | COMPLETE | Existing checkout and replay checks |
| WT3 View Payment Details | PARTIAL | Admin detail passed. Customer history-to-detail parity across unresolved and terminal attempts needs separate qualification |
| WT4 Manage Payment Records | COMPLETE for isolated read-only scope | Authenticated search, filter, page, drill-down, linked evidence and review flags. No explicit mutation or review resolution use case in the supplied diagram |
| WT5 Handle Failed Payment | COMPLETE | Existing signed negative and unresolved handling |
| WT6 Select Top-up Amount | COMPLETE | Existing amount checks |
| WT7 Initiate PayHere Payment | COMPLETE | Synthetic gateway handoff |
| WT8 Process Top-up Payment | PARTIAL | No unattended recovery guarantee for missed callbacks or ambiguous references |
| WT9 Verify Payment Result | COMPLETE | Mocked authoritative retrieval and identity checks |
| WT10 Update Wallet Balance | COMPLETE | Existing atomic posting and rollback tests |

Eight full points and two half points give **9/10 (90%)** isolated functional acceptance, previously 85%. Only WT4 gained credit. Operational changes to money, refunds or review disposition are outside this acceptance. If the owner defines management to require those actions, WT4 remains partial under that broader definition and the corresponding score is 85%.

**GO for Phase 11.4 after approval.** Qualify customer details independently. **NO-GO for shared Neon activation and production.** Require database-owner review of the projection, target verification with actual view dependencies, review of customer identity visibility and query performance, and the outstanding Phase 11.2 merchant and exception-handling gates. To withdraw the projection, first verify the unavailable-evidence fallback, then have the owner revoke view access. Preserve every payment, refund and review record. No schema execution is authorized by this report.
