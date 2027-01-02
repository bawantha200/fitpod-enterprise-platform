# Phase 12.6A — Remaining connected Booking payment acceptance

## Environment and scope

Rojitha at 86413cb, five unpublished commits ahead of the recorded upstream. Existing working changes retained. Phase 12.1–12.5 reports, Booking card refund proposal, Wallet lifecycle and Booking Passcode acceptance informed this run. The 70% starting score and earlier suite counts are historical evidence. The connected test serves the production Customer Web build over trusted loopback HTTPS. It uses real Express routes, a temporary Chrome profile, synthetic accounts and an identity-checked disposable PostgreSQL 18 cluster. The opt-in enforcement harness tests the publication and confirmation guards. The fixture maps identity reads, Booking work and refund processing to distinct restricted roles. The owner sets up synthetic data and reads snapshots. The fixture uses the existing Booking writer permissions and has a local group eligibility quota fixture. No shared database was used.

## Connected financial evidence

The connected journeys share the opt-in test, with separate synthetic bookings. The final published test schedule allows one advance day. Each journey uses a real available slot tomorrow and the server's price. Customer requests are limited to the local fixture routes. A restrictive Content Security Policy and an intercepted form prevent external checkout. The mock supplies independent Retrieval evidence and sends signed form notifications over verified HTTPS to the actual Booking callback. No external PayHere or Tuya operations occurred.

| Scenario | Evidence |
|---|---|
| Individual Wallet | The prior 504 after commit was repeated. Confirmation followed one successful debit and one passcode. A linked credit restored the opening balance and the pass was revoked. Refresh, history, foreign receipt denial, expiry and owner sign-in again were exercised. |
| Individual card | Browser checkout generated a BW order with the quoted amount in LKR. Refresh retained pending status. Missing Retrieval returned 503 and left no passcode. Two matching callbacks produced one payment with the expected gateway ID and one passcode. The receipt and history identified the card. |
| Card cancellation | The original-method obligation matched the original payment and amount. The receipt showed requested, pending and processed states. A submission timeout set the review flag. A fresh worker reconciled the same payment after mocked Retrieval reported REFUNDED. One submission, zero Wallet debits or credits, unchanged balance and revoked pass. A delayed success callback returned 409. |
| Group | An organizer selected an accepted friend and authorized the exact share. The pending group had zero payments and passes. A third customer received 404 on consent and 403 on access status. The invited customer opened their own invitation, saw zero of two paid and confirmed consent. The dashboard showed two paid. A repeated response was rejected. |
| Group financial records | Each payer's stored share matched exactly one linked Wallet debit. The two shares summed to the quote in integer cents. The participant saw their own share in the receipt. Cancellation restored each opening balance through one matching credit per original payment. The group pass was revoked. |

No partial debit is expected at the invitation stage. The group workflow collects authorization before atomic settlement. The isolated suites cover insufficient funds, lifecycle restrictions and concurrent settlement separately. Connected tests did not force a funding race between two independent participants or a mid-consent interruption.

## Defects and restricted access

The existing ordinary details projection omitted encrypted columns. The access status path still passed a truthy string into the projection and selected ciphertext even though it needed only policy state. That produced HTTP 503 for the outsider under the restricted role. Restrict the encrypted projection to the explicit credential read. Status checks retain authorization and time checks. The connected test checks a direct ciphertext read is denied, ordinary responses exclude credential fields, and the invited participant cannot obtain a usable credential early. The protected credential read and simulated lock behavior have separate isolated evidence. No physical device or physical lock was tested.

The test harness uses the same pool identity for simulated runtime connections. Checkout now accepts the same optional identity pool dependency as the hold path. This resolves the fixture's SQLSTATE 42501 on the contact lock without changing default runtime selection. The connected test also corrected a multi-statement parameterized setup error, out-of-range dates, a click on a disabled card control, and the use of the participant ID as the invitation reference. Windows teardown encountered a locked temporary directory. The harness now awaits closing sessions and retries removal of only its verified disposable directory after shutdown. The earlier runs failed before the final assertions and are excluded from passing counts.

## Recovery and operational limits

The normal scheduler runs group deadline recovery and booking lifecycle maintenance. The group dispatcher discovers ready and expired workflows. Booking card capture recovery is a bounded explicit lookup by merchant order. Card refunds have a restricted job view, a one-way conditional submission claim and lookup-only recovery after submission. The connected test selected the outstanding request from the view without supplying an ID and ran competing workers. This was a finite fixture pass. There is no continuous Booking card scheduler or production refund worker. An approved queue selection policy, retry cadence, lease and stale-worker handling, escalation ownership and monitoring are required for unattended qualification. Duplicate refund references remain in durable review in the separate PostgreSQL regression.

The connected run verified reload and an expired session at receipt access, an account switch between full navigations and a lost Wallet response. A delayed response arriving during an active account switch, expiry during pending gateway verification, a dropped refund read, an interrupted group consent and a complete browser or backend process restart remain unverified in the connected journey. Mocked and automated evidence remains separate from actual external acceptance.

## Files and scoring

Changed the Booking repository's access projection and the PayHere repository's optional identity connection. Corrected the Web cancellation notice in useBookings.js. Updated the disposable enforcement harness and the connected customer fixture and added connectedBookingPayments.js and this report. No changes to the shared payments table, policy, credentials, production scheduling or deployment.

| Requirement | Status | Evidence or remaining qualification |
|---|---|---|
| BP1 Refund Booking Payment | Partial | Original Wallet and mocked card paths verified. Merchant refund and operations pending |
| BP2 Pay for Booking | Partial | Connected Wallet and mock card. Physical Android and external gateway pending |
| BP3 Calculate Participant Payment Share | Complete | Server allocation and exact sum |
| BP4 Deduct Booking Payment | Complete | One matched debit for each paying Wallet |
| BP5 Pay Individual Booking Share | Partial | Connected consent and debit. Interrupted multi-participant and device coverage open |
| BP6 View Booking Payment Details | Partial | Connected receipts. Delayed account transition and device checks open |
| BP7 Validate Wallet Balance | Complete | Restricted debit and eligibility regressions |
| BP8 Complete Booking Payment | Partial | Mocked verification and explicit recovery. Unattended and external qualification open |
| BP9 Track Participant Payment Status | Complete | Invitation and paid state verified |
| BP10 View Booking Payment History | Partial | Connected history and receipts. Broader cross-session and card refund history coverage open |

Four complete and six partial give **70%**. The connected evidence improves local coverage within these categories. Phase 12.6B is eligible for preparation after approval. Phase 12.6C external execution, shared Neon and production remain NO-GO pending the gates below.

## Admin evidence

The separate connected Chrome and disposable PostgreSQL Admin fixture passed with an authenticated read-only session. It checked the original-method pending card refund, reference, review flag, search, filters, pagination, unauthorized access and restart. The repository test checks Wallet refund amounts and the card projection. The Admin authorization suite exercises expired and revoked sessions, missing permissions and prohibited mutations. The group participant evidence was verified in PostgreSQL and Customer Web. The Admin fixture used its own synthetic evidence rather than the group walkthrough's rows. Admin display of each actual group participant payment remains open.

## Connected reruns and checks

The final connected enforcement run passed with one test, zero failures and zero skips. It completed all three walkthroughs, including the corrected card notice, all three successful cancellation responses, pre-access timing checks and teardown. The separate authenticated Admin test passed with one test, zero failures and zero skips. An intermediate initdb attempt timed out and its cleanup reported a failed stop. The failed directory had no server running. The next run used a longer initialization limit and succeeded. Earlier locked temporary directories were left in place. The application still requires a separately approved runtime for the dedicated credential read. This connected test exercises access status only.

The test fixture uses a single restricted connection per operation, and checks the opening, post-payment and post-refund snapshots. An earlier run timed out during cluster setup or execution. The connected timeout is now 360 seconds. The original opt-in test retains its normal limit. A separate run finished the group and card checks but missed a cancellation response in the final count. Immediate navigation was replaced by waiting for the cancellation notice and checking the response. A subsequent run used the wrong page label as its wait condition. During that investigation the Web view model was found to announce Wallet credit for every paid cancellation. It now directs card customers to their receipt and retains the Wallet credit notice only for Wallet refunds. The browser assertion checks the notice after a card cancellation.

The connected Admin regression uses the existing opt-in harness from backend with FITPOD_ADMIN_WALLET_ACCEPTANCE=1, FITPOD_WALLET_BROWSER_TEST=1, the disposable PostgreSQL configuration above and a test-only passcode key. Run node --test --test-name-pattern="persistent Wallet acceptance" tests/adminRbac.postgres.test.js. The additional unit rerun used node --test tests/bookingCreation.test.js tests/bookingPayhere.test.js tests/walletPayhere.test.js and passed 41 tests. This overlaps the selected backend suite. The final Web notice check uses node node_modules/eslint/bin/eslint.js src/customer/features/bookings/viewmodels/useBookings.js and node --test "tests/*.test.js" "tests/*.test.cjs" from web-app. Backend syntax checks use node --check on the edited source and fixture files. Git whitespace uses git diff --check.

## Regression commands

From the repository root use PowerShell. Set the test process environment only.

```powershell
$env:VITE_API_URL='/api'
npm.cmd --prefix web-app run build
$env:NODE_ENV='test'
$env:M02_LOCAL_PG='1'
$env:FITPOD_BOOKING_CONNECTED_TEST='1'
$env:DATABASE_URL='postgresql://127.0.0.1:1/isolated'
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
Set-Location backend
node --test tests/bookingEnforcement.postgres.test.js
```

The connected harness uses its own generated test credentials and independently verifies the temporary cluster. For the separate backend suite use the same isolated test settings, clear inherited database and gateway settings in the test process, then set the unreachable loopback placeholder and random test-only passcode encryption key. The selected command was

```powershell
node --test --test-concurrency=2 tests/bookingCancellation.test.js tests/bookingPayhere.test.js tests/cafePayment.postgres.test.js tests/walletRetrieval.test.js tests/groupWallet.test.js tests/groupBooking.test.js tests/accessWorker.postgres.test.js tests/adminPayment.test.js tests/walletLifecycleProposal.postgres.test.js tests/customerSession.test.js tests/adminWallet.postgres.test.js tests/accessLifecycle.test.js tests/accessPersistence.test.js tests/demoAccess.test.js tests/refundSandbox.test.js tests/payhereSettlement.postgres.test.js
```

Run from each respective client folder.

```powershell
# Customer Mobile
node --test --test-concurrency=2 test/trackB2.test.cjs "tests/*.test.js" "tests/*.test.cjs"
# Web
node --test --test-concurrency=2 "tests/*.test.js" "tests/*.test.cjs"
npm.cmd run build
node node_modules/eslint/bin/eslint.js src/customer/features/wallet/models/topupFields.js src/customer/features/wallet/models/activity.js src/customer/features/wallet/views/TopupDetails.jsx src/customer/features/wallet/views/pages/WalletPage.jsx src/customer/features/wallet/viewmodels/useTopup.js src/customer/features/payment/views/PaymentHistory.jsx tests/customerTopupDetails.test.js
```

New selected results were 145 backend passes, 318 Web passes and 148 Mobile passes, each with zero failures and skips. Web build, targeted lint and Babel parsing of 17 Mobile files passed. No combined count is inferred. The separate connected runs and any reruns are reported independently.

## Physical Android preparation for Phase 12.6B

After approval, first provide an attended, long-running isolated backend with synthetic owner, invited participant and unrelated customer, a disposable PostgreSQL cluster, restricted runtime sessions, mocked gateway and a trusted certificate for 127.0.0.1. The current Chrome test closes its server and chooses an ephemeral port. It cannot serve as that launcher. Confirm the public CA matches the existing USB development APK. Check the two requested ports are unused and confirm the endpoint belongs to this isolated run before mapping the phone.

```powershell
$adb="$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
& $adb -d shell pm path com.fitpod.customer.dev.usb971
& $adb -d reverse --list
& $adb -d reverse --no-rebind tcp:5297 tcp:5396
& $adb -d reverse --no-rebind tcp:8196 tcp:8196
Set-Location customer-mobile
$env:EXPO_PUBLIC_API_URL='https://127.0.0.1:5297/api'
node node_modules/expo/bin/cli start --dev-client --localhost --port 8196
# Separate terminal with the same $adb definition
& $adb -d shell am start -W -a android.intent.action.VIEW -d 'exp+fitpod://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8196' -p com.fitpod.customer.dev.usb971
# Remove only mappings created for this rehearsal
& $adb -d reverse --remove tcp:5297
& $adb -d reverse --remove tcp:8196
```

Use private synthetic sign-in. Check quote and Wallet validation, interrupt the payment response, resume and restart, then compare history, cancellation and refunds with the database. Repeat with an isolated card simulator before any authorized external checkout. Check group consent and payer-specific receipts, rejection for a foreign account, expiry and reauthentication, revocation and retained history. The USB package needs separate merchant approval for provider checkout. Avoid changing any installed application.

## PayHere preparation for Phase 12.6C

Obtain explicit approval for Sandbox OAuth, Retrieval, dedicated public callback setup, named Booking checkout attempts and their matching refunds. The two unused Wallet approvals are separate. Resolve the earlier HTTP 403 with PayHere Support, confirm the Sandbox Business App has Retrieval and Refund access, and require the SANDBOX token scope. Confirm localhost Web and exact USB package registrations and the corresponding checkout secrets privately. Match BW Web and BK native references to the correct integration. Keep the existing port 5000 tunnel separate. Prove that the dedicated listener routes signed callbacks only to the isolated target. Verify one matching merchant, order, gateway ID, LKR amount and authoritative capture before accepting confirmation. Record opening and closing balances, payment, passcode, refund obligation, submission claim, provider reference, final Retrieval evidence and revocation. Stop on uncertain submission and reconcile the same payment. The normal Booking refund worker remains unwired and test-only. An approved external execution profile and operational owner are prerequisites.

## Merge checkpoint for Wallet late captures

The incoming main lifecycle tests expect a late successful capture on a cancelled Wallet top-up to credit the Wallet automatically. The proposed merge preserves the Rojitha policy of durably recording the verified capture for authorized review before any credit. The development-branch merge carries this behavior provisionally. Final application acceptance and deployment require explicit project-owner approval of the policy.

With the lifecycle review schema installed, the review routine retains one LATE_SUCCESS event for the original payment. The Admin payment evidence view ties the event and timestamp to the existing merchant order reference and amount. Authorized Admin readers can look up the payment using that reference. Reconciliation rereads gateway evidence for the same order. Duplicate notifications do not add another review entry or ledger credit. The customer status remains unresolved while that review is open. No automatic refund, gateway resubmission or Wallet credit follows from the review event.

## Known Admin SQL dependency

The Admin customer-management PostgreSQL test still fails when it attempts to load the original approved proposals:

- `backend/database/proposals/20270101_super_admin_customer_password_reset.sql`
- `backend/database/proposals/20270101_super_admin_customer_password_reset.rollback.sql`

The Admin owner must supply both proposals so that authorized reset, access denial, audit and rollback can be verified on disposable PostgreSQL. The development-branch merge can be reviewed with this known failure. Full regression acceptance and production deployment remain pending.
