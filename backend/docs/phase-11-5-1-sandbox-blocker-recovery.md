# Phase 11.5.1 — Sandbox blocker recovery

Phase 11.5 remains blocked. See the [acceptance report](phase-11-5-wallet-payment-sandbox-acceptance.md) for financial snapshots, callback evidence and prior regression results. No additional external PayHere requests or checkout attempts occurred.

## OAuth and merchant identity

Wallet and the previously successful Café path both POST to https://sandbox.payhere.lk/merchant/v1/oauth/token in Sandbox mode. Both use HTTP Basic with Base64 of App ID, colon and App Secret, the form content type and the literal body grant_type=client_credentials. The app settings are PAYHERE_APP_ID and PAYHERE_APP_SECRET. Checkout merchant secrets are separate. Wallet selects sandbox or www from an explicit PAYHERE_SANDBOX value and requires the matching SANDBOX or LIVE response scope. Café refunds are Sandbox only, require FITPOD_CAFE_CARD_REFUNDS=sandbox and their token helper checks token presence without the Wallet scope check. Wallet queries payment/search and requires a unique result. No confirmed request-format difference accounts for the 403. PayHere must confirm the cause and Retrieval entitlement using the recorded Cloudflare reference and UTC timestamp. [PayHere Retrieval API](https://support.payhere.lk/api-%26-mobile-sdk/retrieval-api)

PayHere specifies a mobile app registration for the exact Android package and a secret for that integration. Confirm com.fitpod.customer.dev.usb971 separately from the registered com.fitpod.customer. The USB APK contains the native SDK and its development CA matches. The Wallet checkout and notification verifier use PAYHERE_MERCHANT_SECRET for WT mobile orders and PAYHERE_WEB_MERCHANT_SECRET for WB Web orders. Configure the correct secret only in the isolated backend when authorized and keep the Web localhost registration separate. The Wallet path does not read PAYHERE_MOBILE_MERCHANT_SECRET. No APK or credential changes were made. [PayHere React Native SDK](https://support.payhere.lk/api-%26-mobile-sdk/react-native-sdk)

## Local reconciliation

Re-ran 25 tests with disposable PostgreSQL and mocked responses. All passed, with zero failures and skips. The suites covered Wallet reconciliation, Admin evidence, Booking and Café payment and refund regressions. Existing recovery persists the attempt in PostgreSQL, retries a selected order up to three times with backoff, and re-reads the durable attempt after restart. Retrieval runs outside the transaction. Settlement locks the attempt and atomically links one Wallet credit. Tests cover temporary retrieval failures, concurrent settlement, rollback, replay, late successful capture, conflicting identity and chargeback handling. Scoped review flags remain visible through the restricted projection in the isolated fixture.

The bounded retry applies to explicit recovery. There is no unattended queue, scheduled retry persistence or worker lease. Conflicting identity is rejected without settlement. Durable quarantine for arbitrary conflicts, unsupported reversal statuses and escalation ownership still need agreement. The existing review function handles recognized late success and chargeback evidence. It does not authorize reopening cancelled payments or recovering money by debiting a Wallet. Any unattended design needs an approved review owner, allowed financial transitions, retry and escalation limits, and narrowly scoped database permissions for claims and review events. No code or SQL changes were necessary for the verified behavior. No unattended worker was enabled.

## Cleanup

pg_ctl status for %LOCALAPPDATA%\FitPod\wallet-115\pgdata reports stopped. The directory remains and postmaster.pid is absent. No listeners on 55496 or 5398 and no cloudflared process were observed during verification. The local ngrok API still reports port 5000. The Smart Access Web listener remains on 5397. No Café or Smart Access database operations were performed. Their data contents were outside this cleanup check.

## Resumption checklist

1. Obtain PayHere Support resolution for the OAuth 403. Recheck the explicit Sandbox endpoint and require SANDBOX scope. Confirm authorized payment search before creating any order.
2. Privately verify the localhost Web integration and the exact USB package registration and secret mapping. Web can proceed separately after its gates pass.
3. Start the preserved PostgreSQL data directory on 127.0.0.1:55496 using pg_ctl. Verify database fitpod_wallet_115, data directory and all runtime identities before writes. Qualify dedicated restricted auth and settlement permissions with synthetic customers and an authorized Admin. The existing snapshot uses a read-only role and does not qualify the checkout runtime.
4. Start a dedicated loopback callback on 5398 and a temporary HTTPS tunnel. Verify only POST /api/wallet/payhere/notify routes to this service and reject wrong signatures and unrelated orders. Check the isolation of the actual settlement listener in addition to rejection probes.
5. Run at most one LKR 500 Web attempt and one LKR 500 Android attempt, both under the prior approval and after their prerequisites pass. Use official Sandbox checkout only. Preserve attempt keys and stop on uncertainty.
6. For each attempt record opening and closing snapshots, signed notification evidence, matching retrieval details, one linked ledger credit and both authorized Customer and Admin views. Refresh or restart and verify the same credit remains unique. Close temporary exposure and preserve evidence.

## Acceptance matrix

| Requirement | Isolated status |
|---|---|
| WT1 History | Complete |
| WT2 Top up | Complete |
| WT3 Details | Complete |
| WT4 Manage records | Complete for read-only scope |
| WT5 Failure handling | Complete |
| WT6 Amount selection | Complete |
| WT7 Initiation | Complete in isolation |
| WT8 Processing | Partial |
| WT9 Verification | Complete in isolation |
| WT10 Balance update | Complete |

Wallet Top-up and Payment Management remains at 95% isolated acceptance. Wallet Management remains at 100% isolated acceptance. External Sandbox, Phase 11.6, shared Neon activation and production remain NO-GO. Local regression readiness passed for the scoped recovery path.
