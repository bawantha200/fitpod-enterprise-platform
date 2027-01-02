# Phase 11.5 — Wallet payment Sandbox acceptance

## Preflight checkpoint

Rojitha at 86413cb, five commits ahead of the recorded upstream. There were 159 existing working-tree entries with nothing staged. The Phase 10.6 and 11.1–11.4 evidence remains separate. No external operations authorized yet.

PostgreSQL 18.3 and the local HTTPS certificate are available. The opt-in connected harness uses a temporary loopback cluster, verifies fixture ownership and data-directory ancestry, seeds synthetic customer and Admin identities and uses restricted payment reads. Its setup principal is privileged. Customer Wallet requests in this harness are GET-only. Its temporary database with fsync off is unsuitable for external payment recovery.

The reviewed admin_payment_evidence.sql security-barrier view projects review flags, times and Café refund evidence keyed by payment. It grants SELECT to the shared runtime and revokes public access. The view covers multiple customers. API authorization remains essential. Direct source-table denial and view write denial do not establish per-user SQL isolation.

One authorized Android device has com.fitpod.customer.dev.usb971 installed. In-memory inspection found the matching local CA and PayHere bridge, package and Android SDK classes. No APK changes, session changes or USB remapping. Native execution, Metro bundle, HTTPS sign-in and payment acceptance remain pending. The previously reported mobile merchant registration covers com.fitpod.customer. Confirm the USB package is covered before any Mobile checkout.

Sandbox mode is explicitly true. Merchant ID, distinct Web and default SDK merchant secrets, notification configuration and separate OAuth app credentials are present. Mobile uses PAYHERE_MERCHANT_SECRET. An additional PAYHERE_MOBILE_MERCHANT_SECRET is absent and is not consumed by the Wallet verifier. Presence does not prove authorization. Web uses WB references, Android WT. Verify localhost Web registration and the exact Android integration privately.

Checked the [Checkout API](https://support.payhere.lk/api-%26-mobile-sdk/checkout-api), [Retrieval API](https://support.payhere.lk/api-%26-mobile-sdk/retrieval-api) and [React Native SDK](https://support.payhere.lk/api-%26-mobile-sdk/react-native-sdk). Allow sandbox.payhere.lk only, with /pay/checkout, /merchant/v1/oauth/token and /merchant/v1/payment/search. Require SANDBOX token scope and one authoritative matching order. The existing HTTPS ngrok target is port 5000 and remains untouched. Never reuse it for this test.

## Proposed scope awaiting approval

Use a separate durable local PostgreSQL 18 cluster on 127.0.0.1:55496, database fitpod_wallet_115, with synthetic accounts and restricted runtime identities. Proposed HTTPS origin https://localhost:5396, USB device 5297 mapped only to that service, Metro 8196 and separate loopback callback 5398 through a dedicated temporary HTTPS tunnel. Recheck ports, database identity, grants and TLS before use. Expose only POST /api/wallet/payhere/notify, reject invalid signatures, unrelated orders, methods and paths. No public listener has been started. No shared runtime targets.

Authorize at most one Web and one Android attempt at LKR 500 each, total LKR 1,000, official Sandbox method only. No automatic replacement checkout. Require isolated callback tests and scoped OAuth verification first. Stop on ambiguity. Use synthetic fixtures for failures, interruptions, delayed notifications, duplicates and conflicts. Compare opening and closing snapshots for each attempt. Record payment, merchant and gateway references, verified notification and retrieval, credit count, transaction linkage, balance delta, customer history and Admin evidence. Do not credit from redirects or SDK callbacks.

## Evidence and decisions

Web and Android gateway attempts, notifications, retrieval, external balance snapshots and ledger deltas are untested. No payment was initiated. Scoped recovery reads outside the transaction with bounded retries. No unattended queue or automatic reopening is approved. Persistent exception ownership, restart qualification and reversal handling remain open.

New connected Chrome and disposable PostgreSQL run passed 1/1 with no skips, including fixture-only evidence SQL, restart, unauthorized 401 and authenticated 200 reads. Customer receipt and Admin list and detail had zero overflow across 320, 360, 390, 430, 768, 1024 and 1440 px. Git whitespace check passed. The previous 747 passes are retained evidence. Full regression and build remain pending after approval. Only this report changed in preflight.

| Requirement | Retained isolated assessment |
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

95% isolated acceptance. Wallet Management remains 100% isolated. Phase 11.5 is BLOCKED. NO-GO for Phase 11.6, shared Neon activation and production.
## Approved run and outcome

Approval limited external checkout to one Web and one physical Android attempt at LKR 500 each. Neither checkout was initiated. There are no request IDs, merchant orders, gateway references, successful notifications or settlement receipts for this run. No replacement attempts. Neither channel passed external qualification.

### Actual Sandbox and callback evidence

Three client-credentials requests to the Sandbox OAuth endpoint returned HTTP 403. The last response was HTML with Cloudflare markers, with no confirmed invalid-client error. Support reference a737ce7b3a3fc678-BOM at 2027-01-02 06:46:26 UTC. No access token was issued. SANDBOX scope and payment search could not be verified. The origin of the denial is unresolved. Ask PayHere to trace that reference and confirm Sandbox Business App Retrieval entitlement before any checkout. Do not assume a Live IP requirement or rotate credentials on this evidence.

A dedicated temporary Cloudflare tunnel registered and reached only 127.0.0.1:5398. The rejection-only probe used the application signature verifier and had no database access or success path. Locally and publicly an invalid merchant/signature form returned 400 with the unique probe response, GET on the notification route returned 405, and POST to / and /api/auth/login returned 404. This proves routing and rejection only. Valid notification delivery and settlement still require a separately verified restricted service. The tunnel and listener closed. ngrok remained on 5000.

The USB package differs from the reported registered Android package. Require portal confirmation for com.fitpod.customer.dev.usb971 and its corresponding Sandbox merchant secret in the isolated runtime, or an approved matching trusted build. No APK, credential, session or merchant changes. No physical checkout, login or restart result.

### Dedicated isolated PostgreSQL

Created PostgreSQL 18.3 on 127.0.0.1:55496, database fitpod_wallet_115 with SCRAM, fsync and synchronous commit enabled. Verified the data directory under %LOCALAPPDATA%\FitPod\wallet-115, address, port, database, fixture role and absence of a Neon branch before preparing the synthetic schema. The bootstrap credential is DPAPI protected. Applied the reviewed Admin evidence projection locally. Checked SELECT under SET ROLE fitpod_shared_runtime with no raw review read or view writes. The synthetic customer and staff identity rows are fixtures only. No production application process or writable settlement runtime was attached. Dedicated login, RBAC, financial grants and callback wiring must be qualified before checkout. Existing disposable lifecycle guards were retained.

| Measure | Opening | Closing |
|---|---:|---:|
| Wallet LKR | 0.00 | 0.00 |
| Payments | 0 | 0 |
| Ledger rows | 0 | 0 |
| Admin payment evidence rows | 0 | 0 |

The cluster was stopped after the closing read and retained on disk. These unchanged counts establish absence of activity only. The separate connected Chrome fixture used synthetic data. No shared migration or historical changes.

### Regression and recovery

The initial 487 passes comprise 25 settlement, retrieval and Admin tests, 145 Mobile tests and 317 Web tests. A separate backend run completed with 145 passes and no failures or skips. The earlier connected Chrome result is reported above. Web build, targeted lint, Mobile syntax and Git whitespace passed. The 747 Phase 11.4 passes remain historical evidence. No application source changed in this checkpoint.
