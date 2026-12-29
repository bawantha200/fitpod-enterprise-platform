# Shared payment transition

Owner review required. These scripts target the existing Café and Phase 04 baseline.
Stop if the approved branch, schema, runtime grants or Booking rule differ. Never
run this sequence as an application login. The cleanup requires PostgreSQL 15+
and a maintenance window. Use the payments and Booking function owner.

## Responsibilities

- A Café order changes state through cafe_orders and cafe_order_status_history.
  Cancellation while PayHere is pending stops fulfillment only. A cancelled
  attempt leaves an open order retryable. Refunds retain the original successful
  attempt and a matching Wallet credit.
- A verified cancellation is a FAILED attempt with cancelled_at. Preserve the
  three existing database statuses and the customer API mapping. A client
  redirect, SDK dismissal or customer order cancellation cannot set this field.
- request_key is the existing client UUID, renamed in place and currently
  constrained to TOPUP. The merchant reference is generated independently for
  a gateway attempt. Ledger references exist only after a balance movement.
  Keep the original customer-scoped partial unique index. Review its scope
  before sharing the key namespace with another payment type.
- The updatable cafe_checkout_payments view keeps its cafe_cancelled_at alias.
  PostgreSQL tracks the renamed column by attribute number. Its grants,
  security barrier, cascaded check option and downstream cafe_order_finance
  dependency remain intact. The ledger role's existing row-lock privilege
  follows the rename. Keep that role NOLOGIN and inaccessible to application
  logins. No direct cancellation grant is added to the Booking role.
- The only new privileged operation marks a pending PayHere TOPUP failed or
  cancelled. The caller must verify the signed notification and amount first.
  The database function is not a gateway verifier. Keep application logins
  private and restrict function execution to fitpod_booking_v4 and the owner.

## Booking retirement and access review

Both directions require the installed, owner-controlled STABLE SQL function
public.m026_retired_ids(). The forward change replaces only the reviewed
four-condition block with three tests on cancelled_at, cafe_order_id and
request_key. The reverse restores both original timestamp tests and the original
request-key and order checks. Both transactions compare the entire rewritten
definition and the ordered set of returned UUIDs against the original snapshot.
The 12-field historical payment projection, cohort hashes and eligibility gates
must stay unchanged. A changed definition or cohort aborts the transaction.
A branch-pinned function can return an empty cohort on a clone. Do not change
its activation or branch gates to make that clone pass. Use the synthetic
retirement test to exercise nonempty membership and fingerprint equivalence.

The owner review script limits INSERT to the nine columns used by the
Booking and top-up repositories. It does not change existing UPDATE rights
or provide row-level isolation for pre-existing status update grants.
Verify all external writers before authorizing it. The restricted grants
survive cutover and rollback. Do not restore table-wide INSERT on rollback.

## Owner execution sequence

1. Obtain explicit authorization for the target branch, snapshot the database
   and rehearse on an isolated clone. In Neon SQL Editor confirm branch and
   database, then run backend/database/payments/verify_20261229.sql. Save the
   counts. Review pg_get_functiondef for public.m026_retired_ids() with its
   owner. Check for external SQL consumers, dynamic SQL, extra column ACLs,
   dependent objects, role memberships and default function grants. Confirm the
   existing Café and top-up migrations are installed. Do not rerun them.
2. Run backend/migrations/20261229_01_payment_expand.sql as one transaction.
   Repeat verification. Only the Booking application role should have execute
   among the runtime roles. No direct financial grants are needed.
   With separate owner approval run
   backend/database/payments/review_20261229_booking_insert.sql on the
   expanded schema only, then repeat verification. It expects the original
   broad INSERT grant. Stop and review if the role already differs.
3. Deploy the compatible backend to all workers. Verify on the authorized test
   environment that duplicate and negative callbacks reconcile, a cancelled
   attempt can be retried, and a successful payment credits once. Stop here if
   any old code, reporting task or payment consumer still needs the old table
   names. The old backend lacks the cancellation permission fix.
4. Obtain separate cleanup approval. Drain jobs, API traffic and webhook
   processing with durable retry or queuing. Recheck counts. Execute
   backend/migrations/20261229_02_payment_cutover.sql in full. This takes an
   exclusive payments lock, verifies every key and timestamp, recompiles the
   owner-controlled Booking rule if present and removes the old top-up
   timestamp. Unknown routine references or a mismatched rule abort the
   transaction. Do not disable these checks. The two forward files are
   ordered, single-use migrations.
5. Repeat verification. Compare counts by type and status during the write
   pause. Check view grants and restricted logins, Booking readiness and
   durations, history, Café order retrieval and finance reports. Restart
   drained workers with the compatible code before resuming queued callbacks.
   Reconcile any pre-expansion failed deliveries with verified gateway evidence.

## Rollback

On a transaction error issue ROLLBACK if necessary. Do not continue to the
next script. Before cutover, retain expansion and the compatible backend while
investigating. After cutover, keep writes paused and obtain owner approval for
backend/database/payments/rollback_20261229_cutover.sql. It returns to the
expanded schema, including keys and cancellations written since cutover.
Repeat the verification and role checks before resuming. It does not undo
settlements, remove the restricted helper or require historical migration
replay. If validation fails keep the current schema, investigate on the
snapshot and reconcile new financial activity before any restore.
