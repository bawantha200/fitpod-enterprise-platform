# Payment lifecycle and reconciliation

Payment attempts use five statuses. Booking, order, funding and refund statuses retain their own meaning. Returning funds, cancelling a paid booking, or rejecting a paid Café order preserves the original successful payment. Group settlement posts verified wallet debits and successful payments in one transaction, with the existing participant, deadline and balance checks.

| From | To | Evidence and handling |
| --- | --- | --- |
| PENDING | PENDING | Unresolved result, signed PayHere pending, timeout, or browser/native dismissal. |
| PENDING | SUCCESS | Verified PayHere success or an atomic internal settlement. Existing locks, unique ledger references and exact amount checks apply. |
| PENDING | FAILED | Verified PayHere failure or authoritative internal failure. |
| PENDING | CANCELLED | Verified, permitted cancellation. A signed PayHere cancellation records its timestamp. |
| PENDING | EXPIRED | An explicitly recorded deadline has elapsed, the attempt never went to PayHere, and no gateway transaction or ledger entry exists. Slot expiry still follows booking rules. |
| FAILED, CANCELLED, or EXPIRED | SUCCESS | Authoritative late success only where the flow can settle safely. Top-ups credit once. Booking receipts never revive an expired or lost slot. Café attempts already closed record a review event for manual handling. |
| SUCCESS | SUCCESS | Duplicate or older notifications cannot undo settlement. |

PayHere signs callbacks. Codes 2, 0, -1 and -2 indicate success, pending, cancellation and failure. Code -3 records a durable chargeback for review and blocks further automatic progression. Review entries are deduplicated per attempt and event. Resolve financial effects through a separately authorized reconciliation. [PayHere Checkout API](https://support.payhere.lk/api-%26-mobile-sdk/checkout-api)

The API exposes a canonical outcome alongside legacy fields where existing clients depend on them. New Web and Mobile clients display the same attempt labels and handle unknown values as unavailable. Admin reservations can filter attempt outcomes separately from aggregate funding. Existing reservation summary exports still represent booking funding. The Café fulfillment projection retains restricted operational fields.

## Pending PayHere reconciliation

Read-only production evidence found 95 pending attempts, comprising 70 wallet top-ups, 22 bookings and 3 Café orders. All 95 had no paid or cancellation timestamp. The owner reports sandbox-only traffic. The sandbox merchant portal was unavailable, so the gateway outcomes remain unverified. All 95 rows were left intact. [Read-only aggregate query](../database/checks/payhere_pending_reconciliation.sql)

1. Confirm access to the correct Sandbox merchant account and an authorized reconciliation window. Rerun the aggregate query using the reviewed read-only connection. Keep per-reference data in the restricted reconciliation system.
2. Match each attempt against provider or Finance evidence by merchant order reference, merchant environment, amount, currency, time and provider transaction identifier. Record evidence and the reviewer. Leave absent, mixed or inconclusive evidence pending.
3. For a confirmed success, use the existing authenticated, idempotent callback processing path with retained provider evidence. Check the exact wallet entry, booking slot disposition, or Café fulfillment and stock effects before marking the review complete. Escalate any unsuccessful late settlement or chargeback to Finance. Use authoritative cancellation or failure evidence for the corresponding outcome.
4. Compare counts, ledger and inventory invariants after each approved batch. Preserve the full record and review trail. Age alone cannot close any of these PayHere attempts.

## Cutover and recovery

Apply the lifecycle migration during the existing verified writer drain, after the five prerequisite scripts and before starting the candidate backend or replaying callbacks. Verify schema, scoped routine grants and baseline counts. Keep the original callback spool and recovery checkpoint until ingress handoff and replay accounting pass. Keep the coordinated Staff changes and existing publication protections in their reviewed order. [Coordinated release](production-staff-cutover.md) and [callback intake and writer drain](production-cutover-intake.md).

The rollback restores the prior constraints, finance view and top-up routine. It re-encodes only cancellation evidence the old schema can represent. It stops if any review event, expiry evidence, booking cancellation or later success carrying a cancellation marker exists. Keep writers fenced and use approved forward recovery if a guard fails. Preserve the spool and review records. [Migration](../migrations/20270101_payment_lifecycle.sql), [postflight checks](../database/checks/20270101_payment_lifecycle_verify.sql) and [rollback](../database/payments/rollback_20270101_payment_lifecycle.sql).
