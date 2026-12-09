# Paid Booking Cancellation

The ordinary FitPod API keeps paid cancellation disabled until the Wallet implementation is ready. The isolated development sandbox can cancel a paid booking and revoke its Access Pass without issuing a refund.

## API contract

`POST /api/bookings/:bookingId/cancel-paid` requires a customer bearer token and takes no request body. The booking owner is the Individual customer or the Group organizer. Group cancellation applies to the entire booking.

```json
{
  "success": true,
  "message": "Booking cancelled successfully.",
  "data": {
    "booking_id": "booking UUID",
    "status": "CANCELLED",
    "payment_status": "COMPLETED",
    "cancelled_at": "2026-12-06T08:00:00.000Z",
    "already_cancelled": false,
    "refund_processing": "NOT_INTEGRATED"
  }
}
```

A replay of a cancellation performed by this endpoint returns the original timestamp with `already_cancelled: true`, including after the deadline. Other cancelled bookings are ineligible. The endpoint returns `400` for a malformed UUID when enabled, `401` for missing or invalid customer authentication, `404` for a missing or unauthorized booking or missing customer profile, `409` for ineligibility, unresolved or ambiguous funding, a deadline breach, or lock contention, and `503` when paid cancellation is disabled. Existing unpaid endpoints retain their own contracts.

`GET /api/bookings/:bookingId` adds a nullable `paid_cancellation` field. It is populated only for an authorized owner or organizer with a confirmed, fully paid booking, verified original funding and time remaining when the isolated mode is enabled.

```json
{
  "deadline": "2026-12-06T08:15:00.000Z",
  "server_now": "2026-12-06T08:00:00.000Z",
  "expected_refund": {
    "amount": "1250.01",
    "currency": "LKR",
    "destination": "FITPOD_WALLET"
  },
  "refund_processing": "NOT_INTEGRATED"
}
```

The preview exposes only the caller's amount. The nested `server_now` comes from the eligibility check. Mobile uses that sample and elapsed monotonic time, refreshes it on focus and foregrounding, and hides the action at expiry. A cancelled booking remains paid and retains its timestamp and payment history. My Bookings reloads on focus and still includes the organizer and previously paid Group participants.

## Eligibility and transaction

Only `CONFIRMED` bookings with `COMPLETED` payment can transition. The database uses `clock_timestamp()` and the strict predicate `now < LEAST(created_at + INTERVAL '60 minutes', start_time)`. The equal boundary is closed. Authorization, state, and the clock are checked after locking, and the guarded status update samples the clock again after funding validation.

The service begins one PostgreSQL transaction and resolves the caller's customer profile. It locks the pod first, the booking second, and its Access Pass before final validation and mutation. The pod-first order matches reservation creation and Group settlement. Booking payment writers serialize their changes through the booking row. The current PayHere callback can lock its payment row before its booking row, so cancellation reads the payment records under the booking lock without acquiring payment row locks. Before introducing reversal or refund writers, agree on the locking protocol for those writers and eliminate any booking/payment lock inversion before adding payment row locks here.

Booking writes `CANCELLED`, `cancelled_at`, `cancellation_reason`, and `updated_at`, then revokes the Access Pass in the same transaction. Payment rows and Group participant or settlement history remain intact. Existing availability and reservation logic excludes cancelled bookings after commit, including their booking-owned changeover buffer. Operating hours, cleaning windows, and buffers belonging to other bookings still apply. Existing columns and status values cover these changes.

## Original payment identification

- An Individual Wallet payment must correspond to exactly one original debit. Booking verifies the payment UUID, debit amount, booking reference, and Wallet owner. Group Wallet payments must have one verified successful debit per paid customer, including the organizer. Participant status establishes who paid. Participant shares and current headcount are never used to compute amounts.
- A PayHere `SUCCESS` can also be a late receipt. The current booking-confirmation callback writes the booking update, original payment's `paid_at`, and initial Access Pass in the same transaction. Booking requires a single qualifying PayHere payment with the same PostgreSQL timestamp as both the booking confirmation update and pass creation, plus a gateway receipt ID. A late receipt without this evidence is excluded. If a historical booking lacks confirmation evidence, the endpoint fails closed unless there is independently verified Wallet funding. A prior pass or later edit to the confirmation timestamp can make a historical PayHere booking ineligible. Validate a durable booking-funding marker or explicit reconciled evidence for any affected history before rollout.
- Booking rejects unresolved PayHere attempts, duplicate or conflicting original funding, missing payer/debit evidence, unsupported funding, and amounts that do not total the stored booking total. It uses exact integer cents and returns decimal strings. Current booking funding is denominated in LKR.

## Wallet handoff

The proposed teammate-owned helper is `creditCancelledBookingPayments({ client, bookingId, funding })`. Booking supplies the existing PostgreSQL transaction client before `COMMIT`, at the handoff immediately after revoking the Access Pass in `paidBookingCancellationService.js`. Each member of `funding` has the following fields.

| Field | Value |
| --- | --- |
| `paymentId` | Original successful payment UUID and refund identity |
| `customerId` | Actual payer's customer profile UUID |
| `amount` | Exact original amount as a decimal string |
| `currency` | `LKR` |
| `originalPaymentMethod` | `WALLET` or `PAYHERE` |

The helper must atomically credit 100% of each original payment to that payer's FitPod Wallet, regardless of payment method. It must share the Booking transaction, lock affected Wallets deterministically by customer ID, and leave the commit to Booking. Any failed or incomplete credit must throw so Booking rolls back all cancellation, revocation, and refund writes. Use database-backed uniqueness keyed by the original payment UUID and treat replays as idempotent only if an exact persisted refund matches the original payment, payer, amount, currency, and booking.

Wallet should provide a viewer-scoped persisted refund result for the cancellation response and future details reads. Include the original payment UUID, persisted refund or ledger UUID, amount, currency, destination, and credited timestamp only when there is a corresponding committed credit. Replay should read the same evidence. Other Group payers' amounts and refund identifiers must remain private. The UI can show a completed refund only with that persisted evidence.

PayHere reversals, chargebacks and disputes, and exceptional Admin refunds must use a shared per-original-payment reconciliation or entitlement record with mutually exclusive refund outcomes. Resolve or block amounts that are already reversed, already returned, in dispute, or pending external reconciliation. An Admin or gateway path must check the same entitlement before returning money. Coordinate external calls with a persisted claim and gateway idempotency or reconciliation so that retries, delayed callbacks, or timeouts cannot issue a second return. Route late receipts to separate reconciliation using their own payment UUIDs. Booking currently does not initiate PayHere refunds or handle Admin or dispute workflows.

Enable paid cancellation for normal customers only after the real transactional Wallet credit, persistence and uniqueness, coordinated reversal and exceptional refund checks, refund-evidence UI, and end-to-end credit and rollback tests are ready. Keep the production route fail-closed and the details preview unavailable until then.

## Physical Android testing

1. In `backend/.env`, configure `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID` for the isolated test branch. The guard checks verified TLS, branch identity, and separation from the normal `DATABASE_URL`. [Sandbox setup](group-booking-invitations.md#isolated-postgresql-verification)
2. Set a test-only `TEST_GROUP_DEMO_PASSWORD` of at least 12 characters in the current backend shell. With `NODE_ENV` unset or set to development, run `node scripts/runTwoRoundSandbox.js --paid-cancellation-dev` from `backend`. Keep the terminal open. The API binds to localhost port 5051 and creates only synthetic accounts and balances in a disposable schema.
3. With a physical Android device connected over USB with debugging authorized, run `adb reverse tcp:5051 tcp:5051` and `adb reverse tcp:8081 tcp:8081`. In the mobile shell, set `$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5051/api'` for this run, then start Metro with `npx expo start --dev-client --localhost --clear` from `customer-mobile`. Open it in an already-installed FitPod development client.
4. Sign in as `organizer@fitpod.test` with the test password. Create and pay a future Individual booking using the sandbox Wallet. For Group, invite `friend-one@fitpod.test`, sign in as that customer to accept the invitation, then return to the organizer after settlement. Test the countdown, background and foreground, modal, and cancellation. Confirm the cancelled status, original Paid status, revoked pass, unchanged Wallet, and restored slot. Sign in as the participant to verify the cancelled booking is still in history.
5. Stop the sandbox with Ctrl+C and let it remove its schema. Remove both ADB reverse mappings and the temporary API override. Sign out of the synthetic account before switching the client back to another backend.
