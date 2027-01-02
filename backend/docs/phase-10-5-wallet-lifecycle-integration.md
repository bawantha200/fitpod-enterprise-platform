# Phase 10.5 — Wallet lifecycle integration

## Decision

**GO for isolated review. NO-GO for shared development activation or production deployment.** Phase 10.6 requires separate approval. The implementation covers W2, W5, W6 and W7 in the disposable harness. The browser and database checks exercise separate layers. A signed-in client driving the entire deployed stack has not been verified.

Baseline was Rojitha at 86413cb, five unpublished commits, 65 existing short-status entries including grouped directories. Phases 10.1 through 10.4 and the existing proposals and tests informed this work. HEAD and the unpublished commits were retained. All work remains unstaged. No shared migration, customer operation, external provider, credential change or persistent demo reset was used.

## Admin contract and isolation

- Ordinary startup constructs the existing read-only router without an operator. The test fixture alone supplies the operator with NODE_ENV=test and FITPOD_WALLET_LIFECYCLE_TEST=1. These flags alone do not register a mutation in the ordinary application. The lab readiness check requires the disposable fixture identity, local server, constrained status column and enabled debit guard. Missing capabilities fail closed. No unconditional lifecycle column dependency is introduced on the legacy schema.
- The isolated list supports status ACTIVE or INACTIVE alongside existing search and pagination. Detail includes status, version and writable. The existing balance, customer identity, timestamps and ledger stay available. Disabled environments omit status instead of claiming ACTIVE.
- PATCH /api/admin/wallets/:id/status accepts only status, reason, correlation (UUID) and expectedCount (the integer version from detail). Reason is a mandatory choice of CUSTOMER_REQUEST or REVIEW. The verified staff identity supplies the actor. The existing staff session, SUPER_ADMIN role, portal access, full access, admin.wallets.read and admin.wallets.update are required. No balance, actor or other financial input is accepted.
- The restricted operator executes wallet_lab.transition. The existing function locks the wallet, checks revisions, suppresses replays and same-state records, and writes status and audit together. A stale revision or conflicting correlation returns 409. Invalid payloads return 400, unavailable targets 404 and unverified database outcomes 503. Reload before deciding whether to submit a new change.
- Proposal 06 adds a security-barrier view over existing audit_logs and narrow reader rights for the lab operator. No new audit table, unrestricted update or reconciliation UI. Only admin.audit_logs.read holders receive the latest 50 events with wallet, actor, old/new status, reason, time and correlation. Customer responses exclude that history. This proposal is disposable-only and cannot serve as a deployment migration.
- Admin uses the existing directory, detail view, permission checks, session transport and dialog. Confirmation explains deactivation. Pending submission disables controls. Both confirmed and uncertain outcomes trigger an authoritative detail reload. No optimistic status assignment.

## Customer and financial behavior

Wallet reads return balance and status from one query when enabled. Both clients retain balance, history and details, explain inactive status and disable new funding. Previously started top-ups can still be checked. A definite WALLET_INACTIVE response is distinct from an uncertain payment. Customer Web refreshes on visibility and Mobile on focus. An already open screen can remain stale until a refresh or submission. Database enforcement remains authoritative.

Individual booking revalidates before a Wallet debit. The card path checks booking eligibility independently. Group settlement continues through the existing Phase 10.4 atomic member checks, without exposing member status or changing group rules. Café carts and review screens disable Wallet use and top-up prompts while retaining card selection and pending-payment verification. A failed Wallet submission refreshes funds. Deactivation invokes no cancellation or access revocation.

The payments table and existing settlement rules are unchanged. Disposable cases covered a competing freeze and debit, group rejection and replay, Café checkout rollback, an eligible inactive refund, direct card handoff, late authorized top-up credit, duplicate callbacks, terminal and conflicting evidence, mismatched amounts and currency, and recovery after rollback. Ambiguous captures remain evidence for restricted review. No actual gateway or financial reconciliation action was attempted.

## Evidence

| Unique Node test group | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend integration and selected regressions | 51 | 0 | 0 |
| Backend feature suites | 167 | 0 | 0 |
| Wallet disposable PostgreSQL including parent | 25 | 0 | 0 |
| Customer Web and Admin | 315 | 0 | 0 |
| Mobile | 141 | 0 | 0 |
| Total | 699 | 0 | 0 |

688 baseline plus 11 additional tests. The first Mobile run had one failure because the test harness supplies balance by hook position. Restoring the existing hook order resolved it without removing any assertion. The final Mobile suite passed 140 cases, then the four-case focused file passed with one additional rendering test. Three repeats were excluded. PostgreSQL reruns were also counted once.

The PostgreSQL harness uses synthetic rows, restricted SET ROLE connections and generated signed staff sessions with fixture identity and revocation repositories. HTTP coverage includes absent ordinary route, authentication and permission denials, status filter, audit privacy, payload rejection, audit collision rollback, competing requests (200 and 409), idempotent repeats, and activation then deactivation. The customer controller returned the changed state and preserved the synthetic 98.25 balance. This is controller evidence with a fixture identity, not a customer login exercise.

Mocked headless Chrome at 320, 360, 390, 430, 768, 1024 and 1440 pixels passed both scenarios. Admin opened the real routed page, required a reason, handled a simulated conflict, refreshed and confirmed deactivation, then showed Activate Wallet. Customer Wallet showed the inactive notice and balance, blocked Add Money, kept Café card selection enabled and restored funding after an ACTIVE refresh. These were transient Vite fixtures with no saved screenshots. Mobile Babel/React element checks covered balance, history, status visibility and payment choices. No emulator, physical Android, live session restoration, real PayHere or Tuya run. No claim of shared schema verification.

### Commands

The backend suites ran under the Phase 10.4 isolated PowerShell test settings with disposable PostgreSQL 18, a loopback placeholder, generated ephemeral test encryption material, external PayHere regression disabled and inherited database/provider overrides removed. Use a dedicated test shell only.

```powershell
# backend
node --test --test-concurrency=2 tests/adminRbac.postgres.test.js tests/adminWallet.postgres.test.js tests/accessStartup.test.js tests/customerFields.test.js tests/customerSession.test.js tests/cafePayment.postgres.test.js tests/accessWorker.postgres.test.js tests/accessRepository.postgres.test.js tests/payhereSettlement.postgres.test.js
$names='tuyaContractProvider','accessLifecycle','accessPersistence','demoAccess','bookingAvailability','bookingCancellation','bookingCreation','bookingDurations','bookingHistory','bookingLifecycle','bookingPayhere','customerBookingOptions','groupBooking','groupWallet','paidBookingCancellation','walletPayhere','webBookingCheckout','cafePayhere','localDevelopmentStartup','protectedLan','simpleLanPayhere'; $files=$names|ForEach-Object {"tests/$_.test.js"};node --test --test-concurrency=2 $files
node --test tests/walletLifecycleProposal.postgres.test.js
# customer-mobile
node --test --test-concurrency=2 test/trackB2.test.cjs "tests/*.test.js" "tests/*.test.cjs"
node --test tests/walletLifecycle.test.cjs
# web-app
node --test --test-concurrency=2 "tests/*.test.js" "tests/*.test.cjs"
npm run build
node node_modules/eslint/bin/eslint.js src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js src/customer/features/cafe-storefront/views/components/CafePaymentCards.jsx src/customer/features/cafe-storefront/views/pages/CafeCartPage.jsx src/customer/features/cafe-storefront/viewmodels/useCafeFunds.js src/customer/features/wallet/views/pages/WalletPage.jsx src/customer/features/wallet/viewmodels/useTopup.js src/customer/features/payment/services/checkout.js src/customer/features/payment/models/checkout.js src/customer/features/payment/views/BookingPayment.jsx src/admin/features/wallet-management/walletApi.js src/admin/features/wallet-management/WalletManagementPage.jsx tests/walletLifecycle.test.js
```

Web production build and targeted Web ESLint passed. Babel parsed all 11 changed Mobile source files. Git diff whitespace check passed for tracked changes.

## Assessment

| Requirement | Assessment |
| --- | --- |
| W1 Balance | Existing complete, inactive read preserved |
| W2 Wallet details | Implemented in isolation, shared visibility pending |
| W3 Transaction history | Existing complete, remains accessible |
| W4 Individual transaction | Existing complete under the prior rubric |
| W5 Manage Wallet | Isolated directory, controls and audit implemented, acceptance pending |
| W6 Activate | Restricted API verified in isolation, acceptance pending |
| W7 Deactivate | Restricted API and mocked UI verified, acceptance pending |
| W8 Customer wallets | Existing complete, optional status filter added |
| W9 Search | Existing complete, retained with pagination |

Keep the prior accepted baseline of 6/9 (66.7%), customer 87.5% and Admin 50% until acceptance. These are prior ratings, not a percentage inferred from test counts.

## Phase 10.5 files

- backend/database/proposals/wallet/06_isolated_admin.sql
- backend/docs/phase-10-5-wallet-lifecycle-integration.md
- backend/src/modules/payments/controllers/walletController.js
- backend/src/modules/payments/repositories/adminWalletRepository.js
- backend/src/modules/payments/routes/adminWalletRoutes.js
- backend/src/modules/payments/services/walletLifecycle.js
- backend/tests/fixtures/walletAdminLifecycle.js
- backend/tests/fixtures/walletEnforcement.js
- customer-mobile/src/features/booking/useBookingPayment.js
- customer-mobile/src/features/payments/paymentRequest.js
- customer-mobile/src/features/payments/walletAttempt.js
- customer-mobile/src/services/walletService.js
- customer-mobile/src/viewmodels/useCafeReviewPaymentViewModel.js
- customer-mobile/src/viewmodels/useReviewPaymentViewModel.js
- customer-mobile/src/viewmodels/useWalletViewModel.js
- customer-mobile/src/views/components/CafePaymentCards.js
- customer-mobile/src/views/screens/CafeCartScreen.js
- customer-mobile/src/views/screens/PaymentScreen.js
- customer-mobile/src/views/screens/WalletScreen.js
- customer-mobile/tests/mobileArchitecture.test.js
- customer-mobile/tests/walletLifecycle.test.cjs
- web-app/src/admin/features/wallet-management/WalletManagementPage.jsx
- web-app/src/admin/features/wallet-management/walletApi.js
- web-app/src/customer/features/cafe-storefront/viewmodels/useCafeFunds.js
- web-app/src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js
- web-app/src/customer/features/cafe-storefront/views/components/CafePaymentCards.jsx
- web-app/src/customer/features/cafe-storefront/views/pages/CafeCartPage.jsx
- web-app/src/customer/features/payment/models/checkout.js
- web-app/src/customer/features/payment/services/checkout.js
- web-app/src/customer/features/payment/views/BookingPayment.jsx
- web-app/src/customer/features/wallet/viewmodels/useTopup.js
- web-app/src/customer/features/wallet/views/pages/WalletPage.jsx
- web-app/tests/walletLifecycle.test.js

## Phase 10.6 roadmap pending approval

1. Obtain Admin/security approval for effective grants, reason taxonomy, operator isolation and audit visibility. Confirm the database owner approves the production role model, migration, rollback and evidence retention strategy separately. Never run the lab proposals against Neon.
2. Review individual and group Booking admission with Booking owners, Café checkout and credits with Café owners, and Mobile focus, payment and session behavior with the Mobile owner. Confirm reconciliation responsibilities with Finance before any live enablement.
3. In an approved isolated stack run real signed-in Admin and customer clients together, including physical Android, stale screens, reauthentication, denied permissions, concurrent edits, in-flight settlement, recovery, eligible credits and issued booking access. Verify the ordinary unmigrated path again.
4. Require a separate deployment decision after those checks. Keep mutations absent and enforcement off in ordinary environments until approved.
