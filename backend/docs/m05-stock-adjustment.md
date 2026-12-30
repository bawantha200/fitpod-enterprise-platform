# Manual stock correction

Stock and movements > Current stock > Adjust supports Add, Remove and Set count.
Use a purchase receipt for incoming deliveries and Wastage for tracked losses.
A count correction records the signed difference without changing the material cost.
The server rejects inactive materials, negative balances, stale counts and repeated request IDs.
If a conflict occurs, reload the stock page and confirm the physical count.

## Stock-only alternative

For stock corrections alone, review 20261230_m05_stock_only.sql in migrations
and rollbacks. This is a standalone alternative to the three scripts below.
Do not apply both paths. Confirm the target is development-only with the
database owner before execution. The Staff migration history labels this
branch production. Do not execute these proposals on production.

The stock-only script requires the same preflight and migration privileges,
no existing runtime quantity UPDATE or movement INSERT, and specific approval
for INVENTORY_OPERATOR. It combines registration, role assignment and column
grants in one transaction. Use apply-stock-only for the approved forward
session and rollback-stock-only for reversal only if no later grants depend
on it. Confirm the exact assignment, column privileges and unchanged stock
and movement counts before and after. Disposable apply, rollback and reapply
preserved the original balance and added no movements.

## Owner review only

Follow the target, freeze, recovery and preflight steps in m05-remediation.md.
Only fitpod_db on br-green-sunset-ao1gag58 is in scope. The approved metadata check found raw_materials.unit is varchar(30) without
the three-unit constraint. Do not apply the earlier 20261230_m05_runtime.sql
proposal to that schema. The following alternative covers recipe and adjustment
saves only. Do not combine the two runtime proposals.

Verify the reviewed files from database/checks/20261230_m05.sha256, confirm a
recovery point and freeze writes. Run database/checks/20261230_m05_review.sql
before and after. Require an absent inventory_save_recipe function, no
fitpod_m05_entries or fitpod_m05_saves role, no stock.adjust permission, and
an active non-system INVENTORY_OPERATOR with stock and movement reads.
Verify unique recipe ingredient pairs, movement legacy IDs, eligible Cafe
categories and no unexpected default function EXECUTE privileges.

Use a migration principal with CREATEROLE, schema CREATE, object grants and
Staff catalogue rights. Use a fresh approved session per script. Set
fitpod.m05_approval to the corresponding value only after approval.

| File in backend/database/migrations | Approval setting | Expected result |
| --- | --- | --- |
| 20261230_m05_saves.sql | apply-saves | Creates recipe function and NOLOGIN group for shared runtime. Enables quantity updates, movement inserts and required reads. No unit or stock data changes. |
| 20261230_m05_adjust.sql | apply-adjust | Registers inventory.stock.adjust with no default assignments. |
| 20261230_m05_adjust_role.sql | apply-adjust-role | Adds exactly one grant for INVENTORY_OPERATOR. Requires separate business approval for all members. |

The Cafe owner must approve the function's unique-name linking policy and
creation of unavailable zero-price items in an existing active recipe category.
Review function ownership and grants. Confirm all eight fingerprints and
record counts are unchanged. Verify the restricted runtime has EXECUTE,
quantity UPDATE, movement INSERT, supplier and lookup SELECT. Check the
permission is active with exactly the approved assignment. Use the approved
restricted runtime for application connections. Never use an owner login
for normal saves. Recheck permission in the open stock dialog after rollout.

Rollback under the same freeze after disabling writes. Require the exact
original grant and no intervening new dependencies or assignments. Run
the corresponding files in database/rollbacks in reverse order with
rollback-adjust-role, rollback-adjust and rollback-saves. Compare the
preflight output. Rollback preserves all existing inventory and recipe data.
