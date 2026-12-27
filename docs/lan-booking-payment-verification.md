# Simple LAN booking and payment verification

## Release status

The shared development APK can receive these changes through Metro. The earlier Cafe correction restored booking readiness. A later read-only check found that the same readiness gate has closed again after a payment schema change. Physical hold creation remains unverified. The sandbox tunnel returned HTTP 404 and loopback port 5003 refused the connection. A device run is needed to identify the checkout launch failure.

## Booking

The mobile client posts the selected pod, duration, start time and selection key to `/api/bookings`. Simple LAN forwards this Customer route. The booking router checks the bearer token, revocation, active customer profile, maintenance mode and request fields. The controller calls the booking service, which resolves the customer profile. The repository begins the hold transaction and checks readiness before taking the pod lock, pricing or issuing a booking.

The restricted read-only check returned `BOOKING_NOT_READY` at `INCOMPLETE_COMMITMENTS`. An authenticated Simple LAN request reproduced HTTP 503 and rollback in the fixture. The branch had ten readable revisions, six enabled booking guards and restricted issuance. All 18 affected completed bookings lacked occupancy and cancellation snapshots. The retirement function contained 18 reviewed fingerprints and returned zero exclusions. No active hold was overdue and the active commitments had the required snapshots.

The scoped schedule can read the published timeline for durations and availability independently of the hold gate. USB and both LAN launchers use the same ordinary profile, with shared acceptance disabled, jobs paused and sandbox mode enabled. Maintenance was off during the check.

The owner traced the failure to the new `payments.cafe_cancelled_at` column. It changed the whole-row JSONB projection for 29 linked payments, even though all values were null. The current projection matched 0 of 18 reviewed fingerprints. Excluding only `cafe_cancelled_at` matched 18 of 18. Excluding both Cafe columns matched 0 of 18. No linked payment had a non-null `cafe_order_id`. The baseline activation and all six guards matched.

The owner successfully dry-ran and committed the correction as `neondb_owner` on `fitpod_db`, branch `br-green-sunset-ao1gag58`. The retirement function excludes only `cafe_cancelled_at` from the payment fingerprint and its sort key. Either non-null Cafe field makes a linked booking ineligible. The original 18 fingerprints, baseline, branch restriction, security-definer settings, owner, grants and historical records were preserved. The owner reported 18 recognized retirements. A subsequent restricted read-only check independently returned 18 and `versioned` readiness.

The [qualification repair](../qualification/m026/repair-cafe-retirement.sql) records the change outside ordinary migrations. **Do not rerun it on the shared branch.** The script checks the target, owner, grants and complete normalized function definition. It recognizes the reviewed correction, rejects unexpected definitions and accepts only the original reviewed version for a separately approved repair. It preserves the pinned list in place. The reconstructed changes matched the installed definition in a read-only comparison. The [disposable regression test](../backend/tests/bookingCafeRetirement.postgres.test.js) exercises both Cafe exclusions, replay and refusal.

### Later payment schema change

The live booking POST returned HTTP 503 with `BOOKING_NOT_READY / INCOMPLETE_COMMITMENTS`. The restricted read-only check on `fitpod_db`, branch `br-green-sunset-ao1gag58`, as `fitpod_booking_v4` found zero recognized retirements. The same 18 historical completed bookings lack snapshots. No active booking was missing occupancy, a cancellation snapshot, an expiry for a pending hold or a confirmation anchor. The installed function still matches the Cafe-corrected definition and the original 18 fingerprints. The baseline activation, all six booking guards, the ten-revision timeline and pricing for both available pods passed inspection.

`payments` now includes `topup_request_key` and `topup_cancelled_at`. Both are null on all 29 linked historical booking payments. PostgreSQL includes null-valued columns in a full-row JSONB projection. The retirement test models the resulting change from 18 matches to zero and the proposed projection change. The [owner’s read-only comparison](../qualification/m026/check-topup-retirement.sql) checks whether excluding only the two added keys restores the 18 original matches on the live branch. The restricted writer cannot run the full comparison because the projection includes protected passcode columns.

The owner’s read-only comparison returned 0 current retirements, 18 matches using the original payment projection and 18 with the non-null guards. The prepared correction pins the original payment column list and uses the projected object for sorting. Both top-up fields remain eligibility guards. The [repair runbook](../qualification/m026/topup-retirement-runbook.md) records the compatibility checks and exact apply and rollback procedure. Shared database execution is pending approval.

The booking writer lacks access to customer email and cannot lock user rows. The hold and checkout paths use the shared customer runtime for the canonical email when the pools differ. The restricted writer retains the booking transaction and ownership check. The pricing lookup checks for the legacy global schema before querying a pod column, avoiding an aborted transaction. The mobile screen uses the issued price and server clock, retains the selection after temporary failures and reuses the active hold.

## Payments

HTTP 201 creates a pending order. The reported phone run never displayed PayHere. The approved aggregate showed one recent pending order with an empty phone field. That finding cannot identify the device order. The backend returned a boolean sandbox flag and had mobile merchant configuration. The Android package is `com.fitpod.customer.dev`. Confirm its registration with the sandbox merchant and the matching mobile secret privately. [PayHere React Native SDK](https://support.payhere.lk/api-%26-mobile-sdk/react-native-sdk)

Simple LAN checks for the native module and its payment method before creating an order. It validates checkout fields, requires a valid local or international phone number and accepts only sandbox orders with the HTTPS wallet notification path. The Metro log records stage names without customer data. An uncertain result stays pending. The review screen checks the previous order and uses the server-confirmed balance. Concurrent Simple LAN submissions serialize per customer. If an earlier order is pending, the server returns it without a new checkout. An old unresolved order requires provider reconciliation before another attempt.

The existing callback listener defaults to receipt storage. The explicit settlement mode uses the existing signature, amount, currency and order checks, dispatches booking notifications and credits a wallet in one idempotent transaction. Financial maintenance still holds verified receipts. Held receipts require separate review. The configured URL returned HTTP 404 with a tunnel error header. This blocks confirmation after checkout. [PayHere Checkout API](https://support.payhere.lk/api-%26-mobile-sdk/checkout-api)

## Verification

- The full mobile suite passed 122 tests. Mobile lint checked 151 files. Expo Web skips native module access and keeps its HTTPS policy. Android still checks the Metro host and matching API address. The wallet test checks the sanitized message, Retry and the absence of a fabricated balance.
- The backend passed 328 targeted checks. A separate disposable PostgreSQL run passed 17 tests covering registration, Google identity linking, Admin startup, booking enforcement, Cafe retirement and PayHere settlement. The settlement fixture rejected unsigned notifications, created a single order for concurrent requests and credited one ledger entry for repeated signed callbacks.
- The web suite passed 58 tests. Changed-file checks and `git diff --check` passed. The running Simple LAN listener returned 200 for health, 401 for unauthenticated wallet and booking access and 404 for Admin, Staff and diagnostics.
- The installed Simple LAN APK loaded FitPod on the Redmi Note 15 Pro+ after Local network permission was re-granted. Native PayHere registration and the launch stage need device and merchant evidence. The approved external callback and loopback intake need a working connection before a sandbox confirmation attempt.

## Restart and verify

Use separate terminals at the repository root.

```powershell
cd backend
npm run dev:lan
```

```powershell
cd customer-mobile
npm run start:lan -- --clear
```

For an approved sandbox session only, start the dedicated listener in a third terminal. The existing approved tunnel must forward only the wallet notification path to loopback port 5003. Keep the Customer, Admin and Staff listeners private.

```powershell
cd backend
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-usb-development.ps1 -SandboxCallbacks
```

Use the configured sandbox merchant, public HTTPS notification URL and registered development bundle. Confirm that the approved tunnel is active and that the listener reports verified settlement. A GET can return 404 because the intake accepts only POST. A tunnel error header indicates a routing failure. A synthetic unsigned form POST to the approved path must return 400 with `Invalid signature` and leave the wallet unchanged. Stop the listener after testing. The other launch commands are in the [LAN guide](lan-development.md).

### Bawantha’s device checklist

1. Use an authorized synthetic account on the same Wi-Fi. Match the backend and Metro addresses and scan the new QR with the installed development APK. Check session restoration, logout, password login and Google login.
2. Inspect wallet balance and history. Check the verified email and phone. Reconcile existing pending orders with the sandbox operator before starting a fresh test. Press Confirm Payment once.
3. Record only the last PayHere stage and the visible screen. `MODULE_UNAVAILABLE` means the bridge is absent. `INVALID_CHECKOUT` or `SANDBOX_REQUIRED` means validation stopped checkout. `SDK_START` means the JavaScript bridge was called. `SDK_START_FAILED` means the call threw. An `error` or `dismissed` callback requires a status check. A `completed` callback still requires server confirmation.
4. Check status after closing the screen or losing Wi-Fi. Verify a failed or cancelled order leaves the balance unchanged. On a confirmed sandbox payment, compare the displayed balance and one ledger credit with the refreshed wallet. Avoid forwarding raw device logs.
5. With explicit approval for shared test writes, choose a pod, date, duration and available slot. Verify the price and countdown, navigate back and resume the same hold. Check cancellation and expiry with separate holds. Pay once using the wallet or approved sandbox checkout. Confirm the resulting booking in My Bookings.
6. With eligible synthetic friends, send group invitations and verify acceptance and rejection. Confirm the organizer can continue while replies are pending. Check each participant’s eligibility and share. Group payment uses wallets only. A ready response can settle immediately. Ordinary development pauses scheduled retries and deadline recovery. Verify automatic settlement and duplicate protection in the isolated qualification suite.

## Change scope

- Backend booking controllers, services, repositories, readiness and routes under `backend/src/modules/booking`. Customer listener in `backend/src/config/localCustomerApi.js` and diagnostics in `backend/src/shared/http/errorMiddleware.js`.
- Wallet controller, routes, repository, payments index and PayHere service under `backend/src/modules/payments`. Protected launcher and sandbox intake in `backend/scripts/start-usb-development.ps1` and `backend/scripts/sandbox-callback-intake.cjs`.
- Mobile under `customer-mobile/src` in `config/api.js`, `features/payments/payHereSdk.js`, `features/payments/paymentRequest.js`, `features/booking/useBookingPayment.js`, `services/bookingHoldService.js`, `services/bookingPayhereService.js`, `services/paymentService.js`, `viewmodels/useBookingFlow.js`, `viewmodels/useReviewPaymentViewModel.js`, `viewmodels/useWalletViewModel.js` and `views/screens/ReviewPaymentScreen.js`.
- Backend tests for booking creation, enforcement, Cafe retirement, PayHere checkout, wallet, PostgreSQL settlement, Admin startup and local Customer routing. Mobile tests in `lanDevelopment.test.cjs`, `apiUrl.test.cjs`, `mobileArchitecture.test.js`, `groupInvitationScreen.test.js` and `trackB2.test.cjs`.
