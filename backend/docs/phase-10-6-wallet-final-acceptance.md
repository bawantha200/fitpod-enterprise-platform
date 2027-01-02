# Phase 10.6.1 — Wallet acceptance recovery

> [Phase 10.6.2 final decision](phase-10-6-2-admin-wallet-final-acceptance.md) supersedes the historical scores below. W5 passed connected verification. Isolated acceptance is 9/9 with 730 passing results. Shared and production deployment remain blocked.

This section supersedes the earlier results below. Branch Rojitha, HEAD 86413cb, five unpublished commits. No changes to ordinary feature activation, provider configuration, credentials, shared schema or records.

## Verified paths and decisions

- W1–W4 customer principal paths 4/4 (100% in isolation). W2 gains half a point. Real Wallet responses supplied identity, balance and state to both clients. Chrome opened details and expanded a transaction. On the authorized physical USB APK the synthetic customer opened Wallet, refreshed after each change and opened an individual history entry. The expanded row showed Hide details, Transaction and Reference. The first visible detail button near the tab bar required scrolling before the tap worked. No claim about all devices or every transaction type.
- W6 and W7 each gain one point for protected, logged activation and deactivation with a real API and disposable database. W8 and W9 retain full prior credit. W5 retains half credit pending the full Admin shell with persisted identities, revocation and permission changes. Admin principal-path score 4.5/5 (90%). This is a conservative isolated assessment. The staff login handler verified a generated bcrypt credential and issued a signed token. A test identity repository supplied the administrator and grants. The browser supplied a session transport and mounted real pages, not the full portal. Server-side role and permission checks ran on each request.
- Implementation coverage 9/9. Isolated functional score 8.5/9 (94.4%) versus the previous 6/9. **GO for the verified isolated paths. NO-GO for unconditional final acceptance, shared migration, activation and production.** The previous official 66.7% is not changed by a deployment or owner sign-off here. See the separate deployment checklist.

## Diagnosis and fixes

The old failure label grouped several inactive-view checks. Pinning the browser test client to same-origin /api and checking individual stages resolved the observed failure. The earlier trace did not record which assertion failed, so no unique original cause is proven. The real Admin confirmation then exposed a second synchronous submission before React rendered disabled. One 200 and one 409 masked the successful change. A submission ref in WalletManagementPage.jsx now blocks reentry immediately until the refreshed form remounts. Protected SQL checks remain unchanged.

Chrome verified inactive → active → inactive → active, balance 98.25, expansion, funding controls, directory search/filter interaction, reason enforcement, audit and ledger details, refresh and exactly three successful PATCH requests despite paired clicks. Width qualification now waits for the intended responsive layout and compares scrollWidth with clientWidth. A 320px minimum body plus classic scrollbar caused 8px overflow. The customer layout stylesheet removes that minimum only on the Wallet page.

## Physical Android and financial evidence

ADB confirmed the installed com.fitpod.customer.dev.usb971. No installation, data clear or changed system trust. The initial missing health endpoint returned 404. The fixture now requires wallet_lab.ready() before advertising isolation. A temporary Metro copy used a fresh session namespace, no .env, USB port 8196 and device 5297 forwarded to an ephemeral HTTPS port. Existing access demo listeners on laptop 5297 and 8197 were left alone. Synthetic login returned 200. The masked helper used a private input stream. Save password was declined. Temporary mappings, Metro copy, process and control file were removed. The old manual port examples below are superseded. Do not point the normal APK at this fixture.

| Phone after refresh | LKR | Details and history | Add Money |
|---|---:|---|---|
| ACTIVE | 98.25 | Visible | Enabled |
| INACTIVE | 98.25 | Visible | Disabled |
| ACTIVE again | 98.25 | Visible | Enabled |

The restricted synthetic Admin API changed the Wallet while the phone stayed signed in. Financial comparison covered all fixture wallet fields except status, ledger, payments, bookings and Café orders. The disposable suite checked admission races, direct debit denial, individual and atomic group settlement, repeated group notification, eligible Booking and Café credits to inactive wallets, reactivation, late captures, replay, mismatch handling and rollback. Checkout restrictions have repository and client test evidence. The phone did not initiate a top-up, place bookings, complete Café checkout or execute refunds. Non-Wallet Home requests outside the fixture allowlist returned 404. Full interactive checkout, account switching, long-session expiry, live identity stores, issued-access continuity during freeze and owner approval remain open. No external provider operation was attempted.

## Recovery files and commands

Changes relative to 10.6 include web-app/src/admin/features/wallet-management/WalletManagementPage.jsx, web-app/src/customer/layout/customer.css, backend/tests/fixtures/{walletAdminLifecycle.js,walletBrowser.js,walletBrowserEntry.jsx,walletUsb.js} and this report. The USB helper is test-only and requires the isolated Metro namespace, explicit device approval and manual coordination. It is not a standalone launcher. The previous inventory already includes the modified files except the new USB helper and customer.css if absent.

Use the same isolated PowerShell backend prefix below. The ordinary Chrome run uses FITPOD_WALLET_BROWSER_TEST=1. Only the attended USB run added FITPOD_WALLET_USB_TEST=1 to the same command. The browser uses localhost certificate validation and an ephemeral profile. No raw credentials or screen dumps are retained.

## Regression results

Recovery runs passed 26/26 disposable PostgreSQL and Chrome results including the parent, 141/141 Mobile and 315/315 Web. Zero failures or skips in the final runs. Production Web build, targeted ESLint and Mobile Babel parse passed. All seven Chrome widths (320, 360, 390, 430, 768, 1024, 1440) measured zero horizontal overflow. The final financial snapshots matched. The earlier USB run completed the physical checks and snapshot assertion but its combined test failed the preceding width assertion. Chrome alone was repeated after the CSS fix. No duplicate credit.

482 Node results rerun in recovery plus 51 backend integration, 167 backend feature and 29 authentication results retained from Phase 10.6 = 729 unique passing results across the two phases. The unchanged backend suites were not repeated in recovery. This includes the original baseline, extra authentication suites and one connected browser case.

---

# Phase 10.6 — Wallet Management acceptance (historical)

## Decisions

| Gate | Decision | Evidence |
|---|---|---|
| Isolated implementation | GO for continued qualification only | All nine paths implemented at least in the disposable composition |
| Isolated functional acceptance | NO-GO | Connected customer screen unresolved, Admin browser journey incomplete, Android unavailable |
| Shared migration | NO-GO | Lab-only SQL, no approved target or role package |
| Shared activation | NO-GO | No approved production operator, activation or reconciliation controls |
| Production deployment | NO-GO | Outstanding security, retention, finance and client acceptance |

Read Phases 10.1–10.5. Rojitha HEAD 86413cb, 90 initial short-status entries including grouped directories. Five unpublished commits 86413cb, 5456358, 1abd462, f87c917 and 00e28d5 relative to the local upstream ref. No remote sync, staging, commits, deployments or shared operations. Existing work retained. No application logic changed.

## Requirements and scoring

Original nine equal-weight labels from MODULE_03_COMPLETION_AUDIT.md and the Phase 10.1 interpretation. Complete = 1, partial = 0.5, missing = 0. Evidence refers to the existing principal paths. No new manual passes were recorded for any row. W1–W4 use walletController, walletHistory, Web wallet/views/pages/WalletPage and Mobile WalletScreen. W5–W9 use adminWalletRoutes, adminWalletRepository, walletLifecycle, WalletManagementPage and walletApi. See the inventory for exact paths.

| ID and original functional criterion | Automated and isolated evidence | Manual or integrated gap | Conservative credit |
|---|---|---|---|
| W1 View own balance | Customer controller returned 98.25 after transitions, Mobile rendering and Web projections | Connected inactive view unconfirmed, verify device account switching | Complete |
| W2 View details including identity, currency and state | Controller and component tests, optional lifecycle field | End-to-end visibility and physical parity pending | Partial |
| W3 View own transaction history | Owner-scoped pages, Mobile rendering, existing activity tests | Long-list interaction pending | Complete |
| W4 View individual transaction details | Existing projected records and expandable UI | Actual device expansion pending | Complete |
| W5 Manage Wallet through protected administration | Read-only directory, permission checks and HTTP mutation tests | Connected operator confirmation and audit inspection pending | Partial |
| W6 Activate with protected audited reactivation | Restricted HTTP activation, concurrency, no-op and rollback | No accepted operator-to-customer round trip | Pending, 0 retained |
| W7 Deactivate with enforced restrictions | Restricted HTTP deactivation and financial interleavings | Connected freeze, stale checkout and Android pending | Pending, 0 retained |
| W8 View customer wallets and drill down | adminWallet.postgres list, transaction links, pagination and denied access | Actual Admin shell session pending | Complete |
| W9 Bounded customer wallet search | PostgreSQL literal searches by name, email and IDs, validation | Connected filter and pagination interaction pending | Complete |

Implementation coverage 9/9 (100% of paths represented in code, including the lab-only transitions). Keep isolated accepted credit at 6/9 = 66.7%, customer 3.5/4 = 87.5%, Admin 2.5/5 = 50%. No new credit for code presence or for HTTP tests alone. This preserves Phase 10.5's acceptance baseline and does not relabel the implemented activation paths as missing. Shared development acceptance pending, production unqualified. No live score measured.

## Connected evidence and security

New opt-in walletBrowser fixture runs after guarded 06 on the disposable cluster. It builds the actual Web Wallet and Admin page components in memory, uses a fresh Chrome profile and debugging pipe, loopback HTTPS with existing localhost certificate validation, generated synthetic credentials and real Express auth and Wallet handlers. The customer checks use the restricted shared query adapter, Admin uses the existing operator and reader test roles. No payment submission route is exposed on the HTTPS listener. The harness uses fixture staff identity and revocation repositories and an injected Admin session transport. It does not qualify the full server entry point, persistent Admin browser protocol or normal application navigation.

Both password login calls returned successful HTTP responses before the test stopped at **customer inactive**. That checkpoint combined Wallet details discovery, status, balance and disabled funding. No exact failing HTTP status or application defect was established. The fixture now pins Axios to same-origin /api, restricts network destinations via CSP, logs only HTTP method/status and distinguishes checkpoints. Automatic approval review could not run the follow-up because its usage limit was reached. The revised fixture remains unverified. Never record tokens, browser dumps, credentials or customer payloads when debugging.

The Admin browser list, search, transitions, double-submit, audit, customer ledger, reactivation, combined fingerprint and seven connected width checks did not complete. Phase 10.5 mocked Chrome passed 320, 360, 390, 430, 768, 1024 and 1440. That remains separate evidence. No new screenshots. No connected stale Booking or Café checkout or session refresh acceptance.

Signed Admin API tests passed without an operator route in ordinary composition, unauthenticated 401, denied update 403, read-only details without audit events, filter, invalid payloads, protected actor, audit rollback, competing submissions 200/409, replay, balance preservation and customer privacy. Existing RBAC tests cover read access. Audit access requires admin.audit_logs.read in addition to the Wallet read gate. Mutation requires the actual verified SUPER_ADMIN, full portal access, read and update. Restricted ledger writes and unauthorized review access were exercised. No live permission conclusion. Fixture authentication uses synthetic identities. Verify real revocation, customer isolation between multiple live sessions, audit retention and staff profile removal before acceptance.

## Financial and compatibility results

The disposable tests exercised individual debit, group all-or-nothing rejection and settled replay, Café debit and credit, eligible Booking and Café refunds, top-up admission, simultaneous callbacks, failed writes and lock ordering. Direct card handoff and stale Booking prevention have repository or simulated client evidence only. The transition changes status and appends audit, with no booking cancellation, Café cancellation or credential revocation call. Smart Access suites passed independently. A single integrated freeze with existing issued credentials was not proven.

| Verified or reported evidence | Action under isolated policy |
|---|---|
| Unpaid new Wallet admission, inactive | Deny, preserve existing bookings and independent card choices |
| Previously admitted PENDING top-up, valid verified capture, exact amount, LKR, unique unused reference, owned wallet, no posting | Credit once including after deactivation |
| Identical settled callback | No additional posting |
| Terminal failed or cancelled attempt with later capture | Preserve evidence, manual review, no reopen |
| Conflicting or reused reference, inconsistent amount or currency, missing reference, ambiguous receipts | Withhold credit, restricted review, no automatic refund |
| Settlement write fails after capture | Roll back financial effects, retain receipt, revalidate before controlled replay |
| Unverified callback | No settlement authorization |

Unmigrated compatibility was exercised in separate preflight, read-only Admin, registration helper, RBAC, customer session, Booking, Café and startup suites. No single unmigrated server boot with all three interactive logins and registration was proven. Disabled branches omit lifecycle SQL and mutation registration. Enabling before enforcement failed closed. Disallow runtime status changes outside the protected function. No live schema, permission or historical data checks were attempted.

## Migration and recovery

See [deployment checklist](phase-10-6-wallet-deployment-checklist.md) for all objects, permissions, writer coordination, gates and emergency procedure. Lab rehearsal used 01 preflight, injected expansion failure and rollback, 02 expansion, 03 verification, 04 recovery rehearsal and refusal after lifecycle evidence, then 05 enforcement and 06 Admin projection. Expansion compared original Wallet fields, ledger, payments, Café finance and index counts. This does not prove deployed Booking retirement cohort fingerprints. The combined browser snapshot assertion did not run to completion. No financial evidence rollback was performed. Obtain separate owner approvals before preparing any executable shared package.

## Executed tests

| Group | Pass | Fail | Skip |
|---|---:|---:|---:|
| Backend selected integration | 51 | 0 | 0 |
| Backend features | 167 | 0 | 0 |
| Additional Staff login/session and Admin browser sessions | 29 | 0 | 0 |
| Mobile | 141 | 0 | 0 |
| Web including Admin | 315 | 0 | 0 |
| Wallet PostgreSQL with connected Chrome | 24 | 2 | 0 |
| Total Node results | 727 | 2 | 0 |

One distinct failed Chrome case also failed its parent. All 24 original Wallet child checks passed. The prior baseline included that parent, so a clean 699/699 rerun cannot be claimed. No repeat credit. Web production build, scoped ESLint, Mobile Babel parsing of 11 files and tracked git diff --check passed. No native build, device, full lint, live gateway, cloud or production acceptance.

Commands used in dedicated PowerShell test processes from repository root. The backend prefix removes inherited provider and database overrides, uses an unreachable placeholder and an ephemeral encryption value. The final Chrome retry did not execute.

```powershell
$env:NODE_ENV='test';$env:DATABASE_URL='postgresql://127.0.0.1:1/isolated';Get-ChildItem Env: | Where-Object Name -match '^(FITPOD_.*DATABASE_URL|TEST_DATABASE_URL|PAYHERE_.*|PGHOST)$' | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name,$null,'Process') }; $env:ACCESS_PASSCODE_ENCRYPTION_KEY=node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))";$env:FITPOD_PAYHERE_REGRESSION_NEON='0';$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin';$env:FITPOD_TEST_ACCESS_CLIENTS='true'; Set-Location backend; node --test --test-concurrency=2 tests/adminRbac.postgres.test.js tests/adminWallet.postgres.test.js tests/accessStartup.test.js tests/customerFields.test.js tests/customerSession.test.js tests/cafePayment.postgres.test.js tests/accessWorker.postgres.test.js tests/accessRepository.postgres.test.js tests/payhereSettlement.postgres.test.js
$names='tuyaContractProvider','accessLifecycle','accessPersistence','demoAccess','bookingAvailability','bookingCancellation','bookingCreation','bookingDurations','bookingHistory','bookingLifecycle','bookingPayhere','customerBookingOptions','groupBooking','groupWallet','paidBookingCancellation','walletPayhere','webBookingCheckout','cafePayhere','localDevelopmentStartup','protectedLan','simpleLanPayhere'; $files=$names|ForEach-Object {"tests/$_.test.js"};node --test --test-concurrency=2 $files
node --test --test-concurrency=2 tests/staffLogin.test.js tests/staffSession.test.js tests/adminBrowserSession.postgres.test.js
$env:FITPOD_WALLET_BROWSER_TEST='1'
node --test tests/walletLifecycleProposal.postgres.test.js
Set-Location ../customer-mobile
node --test --test-concurrency=2 test/trackB2.test.cjs "tests/*.test.js" "tests/*.test.cjs"
Set-Location ../web-app
node --test --test-concurrency=2 "tests/*.test.js" "tests/*.test.cjs"
npm run build
node node_modules/eslint/bin/eslint.js src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js src/customer/features/cafe-storefront/views/components/CafePaymentCards.jsx src/customer/features/cafe-storefront/views/pages/CafeCartPage.jsx src/customer/features/cafe-storefront/viewmodels/useCafeFunds.js src/customer/features/wallet/views/pages/WalletPage.jsx src/customer/features/wallet/viewmodels/useTopup.js src/customer/features/payment/services/checkout.js src/customer/features/payment/models/checkout.js src/customer/features/payment/views/BookingPayment.jsx src/admin/features/wallet-management/walletApi.js src/admin/features/wallet-management/WalletManagementPage.jsx tests/walletLifecycle.test.js
```

## Android handoff

ADB exited 0 without a device entry. No phone interaction. Reconnect and authorize exactly one unlocked phone. The current ephemeral browser fixture shuts down and restricts methods. It cannot double as a persistent Android checkout service. First qualify a long-running disposable-only backend with trusted USB certificate, synthetic users, restricted pools, no external egress and no payment gateway submission. Reserve unused ports and confirm the APK trusts the issuer. Do not redirect the existing access demo or use a shared backend. The following are manual commands for a future isolated listener on 5396 and Metro on 8196, not evidence of a running service.

```powershell
$adb="$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
& $adb -d shell pm path com.fitpod.customer.dev.usb971
& $adb -d reverse --list
# Stop on port conflicts. Verify trusted TLS for 127.0.0.1 first.
& $adb -d reverse tcp:5396 tcp:5396
& $adb -d reverse tcp:8196 tcp:8196
Set-Location .\customer-mobile
$env:EXPO_PUBLIC_API_URL='https://127.0.0.1:5396/api'
node node_modules/expo/bin/cli start --dev-client --localhost --port 8196
# In a separate PowerShell with $adb defined
& $adb -d shell monkey -p com.fitpod.customer.dev.usb971 -c android.intent.category.LAUNCHER 1
# After the check remove only mappings created above
& $adb -d reverse --remove tcp:5396
& $adb -d reverse --remove tcp:8196
```

Select the isolated Metro URL, confirm the actual endpoint, log in with the synthetic account, compare balance, details and expanded rows. Freeze in Admin while Booking and Café checkout are open. Check refusal, refresh, disabled funding, card availability without submitting, existing access and refunds. Reactivate, resume, sign out and verify a second synthetic account cannot see the first. Stop on any trust or environment mismatch.

## Inventory

Phase 10.6 changes consist of this report, the deployment checklist, backend/tests/fixtures/walletAdminLifecycle.js and the new walletBrowser.js and walletBrowserEntry.jsx fixtures. Below is the complete expanded workspace inventory including pre-existing changes, without attributing them all to Wallet. No staging.

```text
 M backend/src/app.js
 M backend/src/modules/booking/access/demoAccess.js
 M backend/src/modules/booking/repositories/bookingPayhereRepository.js
 M backend/src/modules/booking/repositories/bookingRepository.js
 M backend/src/modules/booking/repositories/groupWalletWorkflowRepository.js
 M backend/src/modules/booking/routes/bookingRoutes.js
 M backend/src/modules/booking/services/paidBookingCancellationService.js
 M backend/src/modules/cafe/repositories/cafePaymentRepository.js
 M backend/src/modules/payments/controllers/walletController.js
 M backend/src/modules/payments/repositories/walletRepository.js
 M backend/src/shared/http/errorMiddleware.js
 M customer-mobile/App.js
 M customer-mobile/src/config/api.js
 M customer-mobile/src/features/booking/useBookingPayment.js
 M customer-mobile/src/features/booking/useDemoPass.js
 M customer-mobile/src/features/payments/paymentRequest.js
 M customer-mobile/src/features/payments/walletAttempt.js
 M customer-mobile/src/services/api/apiClient.js
 M customer-mobile/src/services/authSessionService.js
 M customer-mobile/src/services/walletService.js
 M customer-mobile/src/viewmodels/useCafeReviewPaymentViewModel.js
 M customer-mobile/src/viewmodels/useReviewPaymentViewModel.js
 M customer-mobile/src/viewmodels/useWalletViewModel.js
 M customer-mobile/src/views/components/AccessPassCard.js
 M customer-mobile/src/views/components/CafePaymentCards.js
 M customer-mobile/src/views/screens/AccessPassScreen.js
 M customer-mobile/src/views/screens/BookingDetailsScreen.js
 M customer-mobile/src/views/screens/CafeCartScreen.js
 M customer-mobile/src/views/screens/PaymentScreen.js
 M customer-mobile/src/views/screens/WalletScreen.js
 M customer-mobile/tests/bookingAccessPass.test.js
 M customer-mobile/tests/helpers/groupBookingApiRender.js
 M customer-mobile/tests/mobileArchitecture.test.js
 M web-app/src/admin/features/user-management/models/userManagementModel.js
 M web-app/src/admin/features/user-management/views/pages/UserManagementPage.jsx
 M web-app/src/admin/routes.jsx
 M web-app/src/customer/features/bookings/viewmodels/useDemoPass.js
 M web-app/src/customer/features/bookings/views/DigitalPass.jsx
 M web-app/src/customer/features/cafe-storefront/viewmodels/useCafeFunds.js
 M web-app/src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js
 M web-app/src/customer/features/cafe-storefront/views/components/CafePaymentCards.jsx
 M web-app/src/customer/features/cafe-storefront/views/pages/CafeCartPage.jsx
 M web-app/src/customer/features/payment/models/checkout.js
 M web-app/src/customer/features/payment/services/checkout.js
 M web-app/src/customer/features/payment/views/BookingPayment.jsx
 M web-app/src/customer/features/wallet/viewmodels/useTopup.js
 M web-app/src/customer/features/wallet/views/pages/WalletPage.jsx
?? backend/database/proposals/access/20270101_01_prerequisites.sql
?? backend/database/proposals/access/20270101_02_worker_role.sql
?? backend/database/proposals/access/20270101_03_provisions.sql
?? backend/database/proposals/access/20270101_04_events.sql
?? backend/database/proposals/access/20270101_05_functions.sql
?? backend/database/proposals/access/20270101_06_permissions.sql
?? backend/database/proposals/access/20270101_07_verify.sql
?? backend/database/proposals/access/20270101_08_disable.sql
?? backend/database/proposals/access/README.md
?? backend/database/proposals/wallet/01_preflight.sql
?? backend/database/proposals/wallet/02_expand.sql
?? backend/database/proposals/wallet/03_verify.sql
?? backend/database/proposals/wallet/04_rehearse_recovery.sql
?? backend/database/proposals/wallet/05_isolated_enforcement.sql
?? backend/database/proposals/wallet/06_isolated_admin.sql
?? backend/docs/phase-09-5-isolated-access.md
?? backend/docs/phase-09-6-access-pass.md
?? backend/docs/phase-09-7-1-startup-android.md
?? backend/docs/phase-09-7-2-final-passcode-acceptance.md
?? backend/docs/phase-09-7-demo.md
?? backend/docs/phase-09-7-owner-review.md
?? backend/docs/phase-09-8-1-tuya-preparation.md
?? backend/docs/phase-10-1-wallet-management-audit.md
?? backend/docs/phase-10-2-admin-wallet-readonly.md
?? backend/docs/phase-10-3-wallet-lifecycle-database.md
?? backend/docs/phase-10-4-wallet-financial-enforcement.md
?? backend/docs/phase-10-5-wallet-lifecycle-integration.md
?? backend/docs/phase-10-6-wallet-deployment-checklist.md
?? backend/scripts/access-demo/browser.cjs
?? backend/scripts/access-demo/cluster.cjs
?? backend/scripts/access-demo/demo.ps1
?? backend/scripts/access-demo/evidence.cjs
?? backend/scripts/access-demo/group.cjs
?? backend/scripts/access-demo/install.cjs
?? backend/scripts/access-demo/run.cjs
?? backend/scripts/access-demo/runtime.cjs
?? backend/scripts/access-demo/shutdown.cjs
?? backend/scripts/access-demo/storage.cjs
?? backend/scripts/access-demo/verify.cjs
?? backend/scripts/access-demo/web.cjs
?? backend/src/modules/booking/access/accessLifecycle.js
?? backend/src/modules/booking/access/accessPolicy.js
?? backend/src/modules/booking/access/accessRepository.js
?? backend/src/modules/booking/access/accessWorker.js
?? backend/src/modules/booking/access/isolatedIntegration.js
?? backend/src/modules/booking/access/smartLockProvider.js
?? backend/src/modules/booking/access/tuyaContractProvider.js
?? backend/src/modules/payments/repositories/adminWalletRepository.js
?? backend/src/modules/payments/routes/adminWalletRoutes.js
?? backend/src/modules/payments/services/walletLifecycle.js
?? backend/tests/accessLifecycle.test.js
?? backend/tests/accessPersistence.test.js
?? backend/tests/accessRepository.postgres.test.js
?? backend/tests/accessStartup.test.js
?? backend/tests/accessWorker.postgres.test.js
?? backend/tests/adminWallet.postgres.test.js
?? backend/tests/fixtures/accessBaseline.sql
?? backend/tests/fixtures/walletAdminLifecycle.js
?? backend/tests/fixtures/walletBrowser.js
?? backend/tests/fixtures/walletBrowserEntry.jsx
?? backend/tests/fixtures/walletEnforcement.js
?? backend/tests/tuyaContractProvider.test.js
?? backend/tests/walletLifecycleProposal.postgres.test.js
?? customer-mobile/tests/helpers/isolatedPassClients.js
?? customer-mobile/tests/smartAccess.test.js
?? customer-mobile/tests/walletLifecycle.test.cjs
?? web-app/src/admin/features/wallet-management/WalletManagementPage.jsx
?? web-app/src/admin/features/wallet-management/walletApi.js
?? web-app/tests/adminWallet.test.js
?? web-app/tests/smartPass.browser.mjs
?? web-app/tests/walletLifecycle.test.js
?? backend/docs/phase-10-6-wallet-final-acceptance.md
```
