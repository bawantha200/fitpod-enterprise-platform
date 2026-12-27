# M02.6 payment retirement compatibility

The owner’s read-only preflight on `fitpod_db`, branch `br-green-sunset-ao1gag58`, reported 0 recognized retirements, 18 matches using the original payment projection and 18 with both non-null guards. The correction is staged for review. Shared database execution requires explicit approval.

[repair-topup-retirement.sql](repair-topup-retirement.sql) changes only `public.m026_retired_ids()`. The script pins the exact definition left by the Cafe correction and preserves its 18 fingerprints, target branch, activation, object identity, owner, execution grants and security-definer settings. It compares the IDs returned by the stable projection with the IDs returned by the owner-verified exclusion of the two new fields. It requires the same 18 matches before and after replacement.

## Stable payment fingerprint

The patch builds each historical payment JSONB object from the 12 columns in the original fingerprint. `cafe_order_id` remains in that object and the existing Cafe eligibility checks still reject links with either Cafe field populated. Neither top-up field belongs to the original projection. A non-null `topup_request_key` or `topup_cancelled_at` on any linked payment makes that booking ineligible. The JSONB array still sorts by the projected object so later columns cannot change its order. NULL keys and the original scalar types are preserved.

A restricted read-only check verified that the fixed projection equals the owner-verified projection on all 29 linked payments. It also confirmed the exact Cafe function definition and found no linked payments with populated Cafe or top-up fields.

Adding a payment column no longer changes this fingerprint. Review future payment fields for eligibility semantics before deploying them. In particular, a new cancellation, refund or settlement field may need its own conservative eligibility check. Changes to the meaning, type or name of a historical field still require review.

Six relations still use whole-row projections. These are bookings, booking passcodes, wallet transactions, booking participants, group booking workflows and booking price breakdowns. Before migrating any of those projections to fixed columns, recover the reviewed column lists and types, retain each array’s projected sort key and the existing UTC and DateStyle settings, and verify the exact original cohort against the existing pins in an owner-only read-only comparison. Qualify each projection independently on a disposable database by adding a column and by altering meaningful historical values. Apply them only under separate review.

## Dry run and apply after approval

Use an approved `neondb_owner` session on the direct development endpoint. From the repository root, run the following in `psql`. The script takes the booking settings lock for the transaction and times out if it cannot take the lock. Coordinate the short window with other developers.

```sql
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL fitpod.retirement_repair_action = 'apply';
\i qualification/m026/repair-topup-retirement.sql
ROLLBACK;
```

The dry run must report `Retirement repair apply, definition changed t, recognized 18` for the Cafe-only definition. If it raises an error, roll back and inspect the failure before retrying. Once approved, use the same transaction with `COMMIT;` as the final statement. A repeated apply reports `definition changed f` and checks that 18 retirements are still recognized. Verify 18 again in a fresh read-only connection as `fitpod_booking_v4`, then verify readiness through the existing diagnostic. Shared booking writes for a device check require separate approval.

## Rollback

Before commit, run `ROLLBACK;`. After commit, use an approved owner session and the same script with the rollback action.

```sql
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL fitpod.retirement_repair_action = 'rollback';
\i qualification/m026/repair-topup-retirement.sql
COMMIT;
```

The rollback accepts only the exact Cafe or corrected definition and verifies the function’s original owner, identity and grants afterwards. It restores the Cafe-only definition. With the current schema this returns the recognized count to zero and hold issuance fails closed again. Historical records, payment columns and Cafe safeguards remain intact.
