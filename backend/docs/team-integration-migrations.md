# Team integration database review

The reported production checks inspected the PostgreSQL catalog over verified TLS in a read-only transaction. Rehearsals applied the SQL only to disposable PostgreSQL. Keep production approval separate from the integration branch review.

| Module | Apply | Rollback | Review before activation |
| --- | --- | --- | --- |
| Inventory M05 | [Production-shaped runtime SQL](../database/proposals/20261231_integration_inventory.sql) with `apply-inventory` | [Runtime rollback](../database/proposals/20261231_integration_inventory_rollback.sql) with `rollback-inventory` | Verify every existing material unit has a lookup row and that case-insensitive lookup names are unique. The owner approved linking recipes to matching Cafe items and creating unavailable, zero-price items when no match exists. Staff permission assignments still require separate approval. |
| Customer Management | [Recovery schema prerequisite](../database/proposals/customer_password_recovery.sql), then [restricted access SQL](../database/proposals/20261231_integration_customer_management.sql) with `apply-customer-management` | [Restricted access rollback](../database/proposals/20261231_integration_customer_management_rollback.sql) with `rollback-customer-management` | Keep both Admin UUID allowlists empty until the schema, browser origin and grants are verified. Verify all deployed customer JWT readers honor the session version before enabling writes. |
| Chatbot | [External AI approval migration](../database/migrations/20261226_add_chatbot_external_ai_authorization.sql) with `apply-chatbot-authorization` | [Runtime grant rollback](../database/rollbacks/20261226_add_chatbot_external_ai_authorization.sql) with `rollback-chatbot-authorization` | Apply before starting the integrated Chatbot repository. Keep all inference flags off for initial deployment. Rollback keeps the approval columns, validated constraint and existing records. |

Each review script with an approval value checks the branch, database, owner and session-scoped `fitpod.team_integration_approval` setting. The existing recovery prerequisite requires its own review and a verified target. For any approved rollout, freeze affected writes, capture a recovery point, use a verified direct connection, and abort on the first SQL error. Compare the current schema, effective grants and dependencies to the rehearsal before starting a deployment. Existing hosted Admin restrictions cover Admin access only. The financial maintenance handler stores sandbox callbacks and returns service unavailable for live callbacks. Confirm production callback intake or replay and a drained writer set before starting an affected maintenance window.

## Inventory

Production has `raw_materials.unit varchar(30)` and lacks the three-unit check that the earlier full-runtime proposal required. The new draft retains the column type, validates a foreign key to the existing measurement lookup and adds case-insensitive uniqueness on unit and category names. It applies direct column grants and retains the shared runtime's membership-free startup requirement. The completed-order projection can already read its required Cafe order, order item and status history columns with the shared runtime. The draft adds no Cafe table grants.

Use the new runtime path by itself. The older runtime, recipe-saves and stock-only SQL are separate alternatives. The existing `20261230_m05_export.sql` and `20261230_m05_adjust.sql` register the feature permissions separately, with companion rollback scripts. Review their prerequisites first. Assign permissions only after role-owner approval. If the owner specifically approves the `INVENTORY_OPERATOR` adjustment grant, use the separate `20261230_m05_adjust_role.sql` and its rollback. Roll back assignments and registration before the runtime only where these were introduced for this release. Preserve inventory records, recipes and movement history.

## Customer Management

The verified production catalog has customer status and Staff audit objects. The customer session-version and password-confirmation columns and reset table were absent. The draft adds the minimum status-write grants after the recovery prerequisite, exposes status history through a filtered view and invalidates recovery through a scoped trigger in the status transaction. The shared runtime gains neither raw audit reads nor direct deletes from the recovery table. The role still needs its existing Admin identity reads, customer status updates and audit inserts.

Clear both allowlists and retire the integrated routes before reverting the access migration. Preserve session versions, account states, recovery schema and audit records. Review downstream users of the grants before reverting them.

## Chatbot

Production already has the three approval columns and the older constraint. The reconciliation verifies the column definitions and recognizes the reviewed constraint definitions. It validates the stricter constraint against existing approvals and grants only column-level `SELECT` and `UPDATE` to `fitpod_shared_runtime`. The fresh-schema path creates the nullable columns and starts with empty approval metadata. On rollback, turn off inference and revert the application first, then revoke the new grants and keep the columns, validated constraint and all approval records.
