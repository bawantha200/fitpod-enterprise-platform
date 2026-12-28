# Simple LAN booking and payment verification

## Development verification

The [shared development APK](https://expo.dev/accounts/bawanthas-team/projects/fitpod/builds/119cd8ef-6d17-4958-b78b-dbc2636d6b90) passed the reported physical checks on a Xiaomi Redmi Note 15 Pro+ running Android 17 and HyperOS 4. The user confirmed Simple LAN connectivity across networks, authentication and stale session recovery, hold creation, wallet-funded booking, automatic ngrok startup, direct PayHere booking with a passcode and PayHere wallet top-up with updated balance and history. The latest Metro trace showed `PayHere checkout SDK_START` followed by `PayHere checkout completed`. The earlier `SDK_ACCESS_DENIED` category has no confirmed root cause.

The [LAN guide](lan-development.md) identifies the APK and its verified native logging correction. The booking notes below record the historical readiness failures and completed repairs.

## Booking

The mobile client posts the selected pod, duration, start time and selection key to `/api/bookings`. Simple LAN forwards this Customer route. The booking router checks the bearer token, revocation, active customer profile, maintenance mode and request fields. The controller calls the booking service, which resolves the customer profile. The repository begins the hold transaction and checks readiness before taking the pod lock, pricing or issuing a booking.

The restricted read-only check returned `BOOKING_NOT_READY` at `INCOMPLETE_COMMITMENTS`. An authenticated Simple LAN request reproduced HTTP 503 and rollback in the fixture. The branch had ten readable revisions, six enabled booking guards and restricted issuance. All 18 affected completed bookings lacked occupancy and cancellation snapshots. The retirement function contained 18 reviewed fingerprints and returned zero exclusions. No active hold was overdue and the active commitments had the required snapshots.

The scoped schedule can read the published timeline for durations and availability independently of the hold gate. USB and both LAN launchers use the same ordinary profile, with shared acceptance disabled, jobs paused and sandbox mode enabled. Maintenance was off during the check.

The owner traced the failure to the new `payments.cafe_cancelled_at` column. It changed the whole-row JSONB projection for 29 linked payments, even though all values were null. The current projection matched 0 of 18 reviewed fingerprints. Excluding only `cafe_cancelled_at` matched 18 of 18. Excluding both Cafe columns matched 0 of 18. No linked payment had a non-null `cafe_order_id`. The baseline activation and all six guards matched.

The owner successfully dry-ran and committed the correction as `neondb_owner` on `fitpod_db`, branch `br-green-sunset-ao1gag58`. The retirement function excludes only `cafe_cancelled_at` from the payment fingerprint and its sort key. Either non-null Cafe field makes a linked booking ineligible. The original 18 fingerprints, baseline, branch restriction, security-definer settings, owner, grants and historical records were preserved. The owner reported 18 recognized retirements. A subsequent restricted read-only check independently returned 18 and `versioned` readiness.

The [qualification repair](../qualification/m026/repair-cafe-retirement.sql) records the change outside ordinary migrations. **Do not rerun it on the shared branch.** The script checks the target, owner, grants and complete normalized function definition. It recognizes the reviewed correction, rejects unexpected definitions and accepts only the original reviewed version for a separately approved repair. It preserves the pinned list in place. The reconstructed changes matched the installed definition in a read-only comparison. The [disposable regression test](../backend/tests/bookingCafeRetirement.postgres.test.js) exercises both Cafe exclusions, replay and refusal.

### Historical failure after the payment schema change

The live booking POST returned HTTP 503 with `BOOKING_NOT_READY / INCOMPLETE_COMMITMENTS`. The restricted read-only check on `fitpod_db`, branch `br-green-sunset-ao1gag58`, as `fitpod_booking_v4` found zero recognized retirements. The same 18 historical completed bookings lack snapshots. No active booking was missing occupancy, a cancellation snapshot, an expiry for a pending hold or a confirmation anchor. The installed function still matches the Cafe-corrected definition and the original 18 fingerprints. The baseline activation, all six booking guards, the ten-revision timeline and pricing for both available pods passed inspection.

`payments` now includes `topup_request_key` and `topup_cancelled_at`. Both are null on all 29 linked historical booking payments. PostgreSQL includes null-valued columns in a full-row JSONB projection. The retirement test models the resulting change from 18 matches to zero and the proposed projection change. The [owner’s read-only comparison](../qualification/m026/check-topup-retirement.sql) checks whether excluding only the two added keys restores the 18 original matches on the live branch. The restricted writer cannot run the full comparison because the projection includes protected passcode columns.

The owner’s read-only comparison returned 0 current retirements, 18 matches using the original payment projection and 18 with the non-null guards. The approved correction has been applied on the shared branch. It pins the original 12-column payment projection and uses it for sorting. The original fingerprints, permissions, historical bookings and Cafe and top-up eligibility guards were preserved. The owner confirmed 18 recognized retirements. The [repair runbook](../qualification/m026/topup-retirement-runbook.md) records the procedure. **Do not rerun it.**

The booking writer lacks access to customer email and cannot lock user rows. The hold and checkout paths use the shared customer runtime for the canonical email when the pools differ. The restricted writer retains the booking transaction and ownership check. The pricing lookup checks for the legacy global schema before querying a pod column, avoiding an aborted transaction. The mobile screen uses the issued price and server clock, retains the selection after temporary failures and reuses the active hold.

## Payments

HTTP 201 creates a pending order. The sandbox merchant must have the development package `com.fitpod.customer.dev` registered as an app. Confirm the corresponding mobile secret and the separate web credential privately. [PayHere React Native SDK](https://support.payhere.lk/api-%26-mobile-sdk/react-native-sdk)

Simple LAN checks for the native module and its payment method before creating an order. It validates checkout fields, requires a valid local or international phone number and accepts only sandbox orders with the HTTPS wallet notification path. The Metro log records stage names without customer data. An uncertain result stays pending. The review screen checks the previous order and uses the server-confirmed balance. Concurrent Simple LAN submissions serialize per customer. If an earlier order is pending, the server returns it without a new checkout. An old unresolved order requires provider reconciliation before another attempt.

Simple LAN starts the loopback callback listener and the developer's ngrok agent automatically. The backend verifies that the HTTPS endpoint reaches its own listener before issuing an order. It checks the signature, merchant, order, currency and amount before settlement. Repeated signed callbacks credit the wallet once. Financial maintenance holds verified receipts for separate review. [PayHere Checkout API](https://support.payhere.lk/api-%26-mobile-sdk/checkout-api)

## Pending payment reconciliation

A read-only aggregate on 28 December 2026 found 22 pending PayHere bookings and 70 pending PayHere top-ups on the shared development branch. Of these, 15 bookings and all 70 top-ups were older than 24 hours. The counts cover the branch and cannot identify the successful phone attempts or establish provider outcomes.

Use **Check payment status** for an existing order. For unresolved cases, the sandbox operator should privately match the original order reference to PayHere's result, the callback receipt and the booking or wallet ledger. Check late booking payments against the hold expiry. Leave uncertain records pending and avoid issuing a replacement or changing financial records based only on an SDK result.

## Restart and verify

Use separate terminals at the repository root.

```powershell
cd backend
npm run dev:lan
```

```powershell
cd customer-mobile
npm run start:lan
```

Scan the new QR after Metro is ready. For payments, wait for **FitPod Backend ready**, **Customer API ready**, **Sandbox callback listener ready**, **ngrok HTTPS tunnel ready** and **PayHere sandbox ready**. The [LAN guide](lan-development.md) covers one-time setup and recovery. If ngrok is unavailable, continue with wallet-funded booking and other Customer features.

### Device regression checklist

1. Use an authorized synthetic account on the same Wi-Fi. Match the backend and Metro addresses and scan the new QR with the installed development APK. Check session restoration, logout, password login and Google login.
2. Inspect wallet balance and history. Check the verified email and phone. Reconcile existing pending orders with the sandbox operator before starting a fresh test. Press Confirm Payment once.
3. Record only the last PayHere stage and the visible screen. `MODULE_UNAVAILABLE` means the bridge is absent. `INVALID_CHECKOUT` or `SANDBOX_REQUIRED` means validation stopped checkout. `SDK_START` means the JavaScript bridge was called. `SDK_START_FAILED` means the call threw. An SDK error category or `dismissed` callback requires a status check. A `completed` callback still requires server confirmation.
4. Check status after closing the screen or losing Wi-Fi. Verify a failed or cancelled order leaves the balance unchanged. On a confirmed sandbox payment, compare the displayed balance and one ledger credit with the refreshed wallet. Avoid forwarding raw device logs.
5. With explicit approval for shared test writes, choose a pod, date, duration and available slot. Verify the price and countdown, navigate back and resume the same hold. Check cancellation and expiry with separate holds. Pay once using the wallet or approved sandbox checkout. Confirm the resulting booking in My Bookings.
6. With eligible synthetic friends, send group invitations and verify acceptance and rejection. Confirm the organizer can continue while replies are pending. Check each participant’s eligibility and share. Group payment uses wallets only. A ready response can settle immediately. Ordinary development pauses scheduled retries and deadline recovery. Verify automatic settlement and duplicate protection in the isolated qualification suite.

## Change scope

- Backend booking controllers, services, repositories, readiness and routes under `backend/src/modules/booking`. Customer listener in `backend/src/config/localCustomerApi.js` and diagnostics in `backend/src/shared/http/errorMiddleware.js`.
- Wallet controller, routes, repository, payments index and PayHere service under `backend/src/modules/payments`. Protected launcher in `backend/scripts/start-usb-development.ps1`, automatic ngrok management in `backend/scripts/simple-lan-payhere.cjs` and callback intake in `backend/scripts/sandbox-callback-intake.cjs`.
- Mobile under `customer-mobile/src` in `config/api.js`, `features/payments/payHereSdk.js`, `features/payments/paymentRequest.js`, `features/booking/useBookingPayment.js`, `services/bookingHoldService.js`, `services/bookingPayhereService.js`, `services/paymentService.js`, `viewmodels/useBookingFlow.js`, `viewmodels/useReviewPaymentViewModel.js`, `viewmodels/useWalletViewModel.js` and `views/screens/ReviewPaymentScreen.js`.
- Backend tests for booking creation, enforcement, Cafe retirement, PayHere checkout, wallet, PostgreSQL settlement, Admin startup and local Customer routing. Mobile tests in `lanDevelopment.test.cjs`, `apiUrl.test.cjs`, `mobileArchitecture.test.js`, `groupInvitationScreen.test.js` and `trackB2.test.cjs`.
