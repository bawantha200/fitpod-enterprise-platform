# Phase 12.2 — Booking payment settlement

## Root cause and changes

Both /api/bookings/payhere/notify and the Booking branch of /api/wallet/payhere/notify could reach Booking confirmation from a valid signature without independent retrieval. PayHere signs merchant, order, amount, currency and status. The callback payment_id is outside that signature. A successful callback could supply a substituted or missing gateway identity.

Both routes now use bookingPayhereService.processSignedNotification after their existing signature checks. The service reuses the Wallet OAuth and single-order Retrieval implementation. It reads the expected local payment first and requires authoritative RECEIVED status, matching order, amount, LKR, a valid gateway identity and agreement with the callback ID. Merchant identity is required on the signed notification and checked on Retrieval when present. The OAuth credential and SANDBOX or LIVE scope verification remain in the Wallet service. No shared database locks span the external request.

The repository checks payment and booking IDs, customer ownership and amount again under locks. It checks the current pod and overlapping confirmed bookings, serializes Booking claims for the same gateway identity and checks its use across payments. Existing unique gateway constraints remain necessary across different modules. Payment, confirmation, encrypted passcode and applicable isolated access intent retain the existing transaction and rollback boundary. The publication guard and runtime configuration remain unchanged.

## Transition matrix

| Event | Result |
|---|---|
| Pending eligible Booking, verified capture | Confirm once and atomically preserve existing passcode and access workflow |
| Signed failure or cancellation for pending payment | Mark failed without adopting the unsigned gateway ID. Do not grant access |
| Exact replay on successful payment | Resolve idempotently after matching authoritative identity |
| Delayed failure after success | Keep original financial and Booking state |
| Temporary Retrieval error | HTTP 503. Neither payment nor access advances |
| Wrong order, identity, status or currency in Retrieval, or reused gateway ID | HTTP 409. No settlement |
| Signed reversal notification, refunded or reversed Retrieval state | Decline capture or reversal posting. Retain existing financial history for operator review |
| Verified capture after cancelled Booking, expiry, unavailable slot or failed payment | Use the existing BOOKING LATE_SUCCESS review routine where available. For legacy pending or failed payments retain the capture on its original payment without reopening Booking or access |
| Verified capture on a terminal cancelled or expired payment | Require durable review before acknowledging. Return 503 if review cannot be retained |
| Interrupted transaction | Roll back and recover the same merchant order without a second checkout |

## Recovery, restrictions and policy

Internal recoverCapture re-reads a single order and retries temporary retrieval failures and transaction aborts at most three times. It creates no public route or unattended schedule. Durable review uses the existing function when installed. Availability, permissions, BOOKING support and actual gateway identity uniqueness must be checked under the target restricted runtime. Legacy late-capture evidence is discoverable as a successful payment without completed Booking. Missing Retrieval and conflicting evidence remain pending/non-success responses. They need monitored intake, review ownership and a durable escalation policy for unresolved references. Gateway redelivery is not guaranteed. No DDL was added. A cross-module unique gateway reference and approved review routine are release prerequisites.

Current group checkout allows Wallet consent and atomic funding. No group payment method was added. Group amount calculation, obligations and refunds are unchanged. Eligible paid cancellation still credits FitPod Wallet for both funding methods and retains a unique original-payment refund record and linked ledger entry. Original-card refunds require a financial-owner decision and separately authorized gateway reconciliation. Refunded or revoked access must never reopen after a late capture. No physical provider work occurred.

## Changed files

Booking service, controller, repository and module export, plus the Booking callback branch in the Wallet controller. Updated unit, callback settlement, Booking enforcement, cancellation and access-worker fixtures and tests, including the synthetic pod status column. This document is the only new documentation.

## Regression evidence

The selected backend run passed 86 tests. The final focused rerun passed 31 tests, including the additional unavailable-pod capture case. These runs overlap. The Web suite passed 317 tests and Mobile passed 145. Those runs had zero failures or skips. Web production build passed with npm.cmd. Targeted Web ESLint and Mobile syntax checks passed. The earlier 338 Phase 12.1 passes remain historical evidence.

The disposable callback tests independently mock Retrieval and assert financial records. They cover unavailable Retrieval, mismatched currency, amount, order or identity, gateway ID reuse, concurrent notifications, replay, rollback, explicit recovery and absence of access for ineligible bookings. The restricted Smart Access fixture verifies rollback while a synthetic capture remains recoverable, then one successful payment and one worker provision on replay. No connected device, external gateway or shared database evidence was generated.

The separate opt-in Booking enforcement suite failed in the disposable restricted role run with permission denied for table users. The cause has not been isolated to a regression or a fixture baseline issue. No grants were broadened. Restricted publication and lifecycle qualification remain incomplete, and Phase 12.3 should not treat this check as passed. Git whitespace checks passed and no changes were staged.

## Completion matrix

Phase 12.2.1 traced the original restricted permission failure to the disposable fixture's solo-hold contact lookup and re-established separate restricted identity and Booking sessions. The complete opt-in enforcement suite now passes. The checkout name also uses the existing authorized contact lookup. See [Phase 12.2.1 recovery](phase-12-2-1-restricted-booking-settlement-recovery.md) for reproduction, permissions and final test evidence.

| Requirement | Decision |
|---|---|
| BP1 Refund Booking Payment | Partial |
| BP2 Pay for Booking | Partial |
| BP3 Calculate Participant Payment Share | Complete |
| BP4 Deduct Booking Payment | Complete |
| BP5 Pay Individual Booking Share | Partial |
| BP6 View Booking Payment Details | Partial |
| BP7 Validate Wallet Balance | Complete |
| BP8 Complete Booking Payment | Partial |
| BP9 Track Participant Payment Status | Complete |
| BP10 View Booking Payment History | Partial |

Retain 70% from Phase 12.1. External PayHere qualification, physical Android qualification, durable conflict/reversal handling and the original-card refund policy remain open. No Neon or production release. Phase 12.3 remains subject to explicit approval. Both Wallet Sandbox checkout attempts remain unused.
