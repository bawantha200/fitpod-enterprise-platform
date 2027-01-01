# FitPod coordinated production cutover

Status **HOLD**. On 2027-01-01, GitHub `main` was `0801d0434dafc222eeb4295233b813346491f795`. Local `Bawantha` was at `8924dcfda6c2ddcd15eff18f598a0f0a5d7680b4`, four commits ahead on the Customer Management Admin read-RBAC change. That change authorizes reads through `admin.users.read` and retains the write allowlist and `admin.users.manage` requirement. It needs its own inclusion decision before the release revision is pinned. The earlier `CAFE_CASHIER` proposal and approval are superseded.

## Verified production checkpoint

On 2027-01-01, read-only checks of `fitpod_db` on `br-green-sunset-ao1gag58` and its recovery child `br-noisy-leaf-aolkqgtq` confirmed the two Customer steps had landed. The production Staff ledger contains the four earlier Staff foundation entries. The Inventory ledger contains the earlier `20261225_m05_inventory_public` import. Status of the eight coordinated steps below is based on their catalog, grant and permission signatures.

| Step | Production status and evidence |
| --- | --- |
| Inventory restricted runtime | Pending. Recipe routine, lookup indexes and unit foreign key absent. Both unmatched lookups and duplicate labels counted zero. |
| Stock adjustment permission registration | Pending. `inventory.stock.adjust` is absent. |
| Customer Password Recovery schema | Applied externally. Both user columns and `customer_password_resets` exist. |
| Customer Management access | Applied externally with the correction below. Restricted audit view, trigger and grants verified. |
| Chatbot approval-column grants | Pending. The three approval columns already exist. The shared runtime lacks the reviewed column grants. |
| Payment lifecycle | Pending. The two old validated constraints remain. Expiry column, review table and lifecycle trigger are absent. |
| Inventory Operator stock adjustment grant | Pending. Role has 16 permissions and lacks the adjustment grant. |
| Café Staff operational union | Pending. Role has zero grants and the managed assignment scope routine is absent. |

### Customer Management permission correction

The owner applied both Customer steps in one production transaction. The verified change removed table-level `SELECT`, `INSERT` and `UPDATE` on `public.users` from `fitpod_shared_runtime` and granted those same privileges on the ten legacy columns: `id`, `name`, `email`, `password_hash`, `user_type`, `account_status`, `deleted_at`, `created_at`, `updated_at` and `email_verification_status`. The recovery branch confirmed the previous table grants and the same effective privileges on those columns. The live role also has scoped `SELECT` and `UPDATE` on both `customer_session_version` and `customer_password_confirmed`. It has no `INSERT` on either new column and no table-level `DELETE`.

The enabled security-definer trigger clears recovery records only when a customer's status and session version both change. It uses the fixed `pg_catalog, pg_temp` search path. The shared runtime has no direct execute grant on the trigger function and no recovery-table or recovery-column access. The security-barrier view `fitpod_customer_management_audit_read` is read-only for the role. The underlying audit table retains insert access and rejects direct reads, updates and deletes by that role.

Using the restricted production role in a read-only transaction, customer classification and audit queries succeeded, as did the legacy whole-row `to_jsonb(u)` session read. Non-executing plans passed for legacy user insertion and profile updates, plus the customer status/session and password confirmation updates. The classification returned 19 customer accounts (6 Google, 12 password, 1 unknown). The recovery snapshot and production matched at 21 user rows, 155 payments, 95 pending PayHere attempts, three Staff assignments and the wallet records, based on ordered aggregate fingerprints. Protected Admin grant sets also matched the snapshot at 56 and 11.

Treat these two steps as complete. The reviewed SQL files remain the original package and their checksums stay pinned. The Customer Management rollback SQL predates the external correction and does not address the additional `UPDATE (customer_password_confirmed)` grant. Review any follow-up rollback against the live grants and existing session/recovery behavior before use. Preserve the legacy column grants and forward-retained recovery schema. Keep Customer Management activation and password recovery closed pending runtime and authorization checks.

## Deployed state and startup failure

Render deploy [dep-dcr6mkvb9u1s73fr7u8g](https://dashboard.render.com/web/srv-dcjqrmrtqb8s73evc3i0/deploys/dep-dcr6mkvb9u1s73fr7u8g) built `86413cb` successfully with `npm ci`. At `2026-12-31T14:49:11Z` the process exited during startup with `Invalid restricted booking endpoint`. The production validator checks `DATABASE_URL` before the named booking-pool checks. This error at that stage identifies the shared runtime URL, and logs do not identify which URL predicate failed. Render stayed on `d8a06fb6`. Vercel production serves `86413cb`, where Café order-read by itself opens Transactions.

The local candidate names `DATABASE_URL` and its requirements without exposing values. For the release, set Render's `DATABASE_URL` from the approved secret store to the direct production `fitpod_db` URL for `fitpod_shared_runtime` with verified TLS and required channel binding. Validate the entire restricted URL set and certificate-bound connections with the candidate before staging. The local environment passed the production-mode target validator. The hosted credential still needs verification and correction during the approved window. Keep `/api/health`, the port binding, and startup guards in place.

At the checkpoint, Render Auto-Deploy and PR previews were off and the service was suspended. Its last successful artifact was `d8a06fb6` (`dep-dcr6grnb9u1s73cb2sdg`). Render's environment listing confirms the restricted URL, PayHere Sandbox and Customer allowlist keys exist, but exposes names only. It did not list the checkout pause, financial maintenance or spool keys. Verify the effective flags, credential values and startup behavior with the isolated candidate. Vercel's production alias served the ready `86413cb` artifact (`dpl_HpGXwmroH96qyumkPBEYSNVgdUxt`). The `0801d04` production build and the `8924dcf` preview were canceled. Both direct Render and Vercel-proxied `/api/health` returned 503. The repository excludes the release branch from Git deployments. Establish and verify the hold on automatic publication from `main` before the cutover. [Callback intake, writer drain and publication controls](production-cutover-intake.md)

### Drain and recovery evidence

The 2027-01-01 10:27 UTC owner census of the production compute found one other database session and zero prepared transactions. A follow-up identified an idle `fitpod_shared_runtime` client. The named runtime roles still had database `CONNECT`. Render suspension alone gives no evidence of a complete admission fence. Neither a durable hosted callback spool nor a continuous handoff for the three issued notify URLs has been demonstrated. Prove callback persistence, process replacement and checkpoint recovery before an authorized handoff. Fence application ingress and repeat the owner drain check after all admissions and writers are accounted for.

Neon reports `br-noisy-leaf-aolkqgtq` as a ready child of production, forked at `2027-01-01T09:00:01Z`, WAL `0/881CDF8`. Its pre-Customer schema and baseline aggregates were read successfully. The project retained six hours of point-in-time history at verification. This branch establishes the pre-Customer recovery baseline. It does not establish a recovery point after a verified drain for the remaining release.

## Approved role matrix

| Role | Café POS, Transactions and receipts | Café fulfillment | Inventory | Administration |
| --- | --- | --- | --- | --- |
| `SUPER_ADMIN` | Existing policy | Existing policy | Existing policy | Preserve 56 current grants |
| `SYSTEM_ADMIN` | Existing policy | Existing policy | Existing policy | Preserve 11 current grants |
| `CAFE_OPERATOR` | Yes | Yes | None | None |
| `INVENTORY_OPERATOR` | None | Accepted through preparing, ready and completed | Full approved Inventory set | None |
| `CAFE_STAFF` | Yes | Yes | Full approved Inventory set | None |
| `ADMIN` | None | None | None | Legacy zero-grant role proposed for guarded retirement |

`CAFE_OPERATOR` retains exactly these 11 grants:

- `cafe.categories.read`, `cafe.menu.read`, `cafe.menu.set_availability`
- `cafe.orders.read`, `cafe.orders.create_walk_in`, `cafe.orders.accept`, `cafe.orders.reject`, `cafe.orders.prepare`, `cafe.orders.mark_ready`, `cafe.orders.complete`
- `operations.cafe_reports.read`

`INVENTORY_OPERATOR` will have exactly these 21 grants:

- `inventory.stock.read`, `inventory.stock.adjust`, `inventory.movements.read`
- `inventory.alerts.read`, `inventory.alerts.acknowledge`
- `inventory.materials.read`, `inventory.materials.create`, `inventory.materials.update`
- `inventory.recipes.read`, `inventory.recipes.create`, `inventory.recipes.update`
- `inventory.purchases.read`, `inventory.purchases.record`, `inventory.waste.read`, `inventory.waste.record`
- `operations.inventory_reports.read`, `operations.inventory_reports.export`
- `cafe.orders.read`, `cafe.orders.prepare`, `cafe.orders.mark_ready`, `cafe.orders.complete`

`CAFE_STAFF` receives the exact 28-key union. The migration checks both source sets and the empty union-role baseline. It makes the managed union assignable without opening its grant set to editing. Granular edits to the two operator roles remain available. Controlled stock adjustment is retained by the standard editor, which requires its stock and movements prerequisites. If business approvals change the operator sets later, review the managed union explicitly before updating it.

Inventory fulfillment list, detail, and status-change responses omit prices, settlement fields, payment references and promotions. Transactions and the printable order receipt require Café order read plus Café reports. Inventory lacks walk-in creation and Café sales reports. Existing settlement-driven stock deduction remains under the Café backend. Payment receipts, collection and unrestricted refunds are outside this release.

Move the existing active `cafe@fitpod.lk` from the current two roles to `CAFE_OPERATOR` alone in one audited assignment request. Keep its identity and business records. `inventory@fitpod.lk` and `FP-INV-001` were previously available and must be rechecked. After release, the designated Super Admin creates **FitPod Inventory Operator** with that employee code and email through Staff Management and selects only `INVENTORY_OPERATOR`. The Admin handles the expiring, single-use setup code privately. This cutover generates no setup credentials.

## Legacy ADMIN dependencies

The live catalog shows no legacy profile anchors, expanded assignments, grants or active legacy sessions for `ADMIN`. There are 183 historical legacy sessions and one eligible Super Admin. The foreign keys referencing `roles` belong to Staff profiles, expanded assignments and role grants. The row is active and protected by `roles_admin_metadata_check` and `staff_management_guard_anchor`. Live fallback policies also reference the code. The separate retirement proposal retains the row, name, code and system flag. It requires an eligible Super Admin, an empty live dependency set, verified target and owner, and an explicit retirement approval. It adjusts the metadata constraint and restores the original protective trigger function within the same locked transaction. The disposable rehearsal passed. Schedule retirement separately after the coordinated release is stable and the legacy Admin rollback window has ended. Preserve historical sessions and audit references.

## Recovery and exact release order

1. Verify Neon project `young-morning-07785860`, branch `br-green-sunset-ao1gag58`, database `fitpod_db`, migration hashes and verified direct connection roles. Recheck the zero unmatched/duplicate Inventory lookups, destination schema and grants, operational memberships, Staff migration ledger and the designated Super Admin. Verify Customer session-version/status enforcement in deployed readers and keep the Customer Admin allowlists empty until activation is approved. Confirm the Render credential correction and its rollback plan. Qualify the paired backend and frontend against isolated production-shaped data before changing public routing.
2. Freeze affected Admin and Staff authentication and operational write routes through all ingress paths, pause jobs and drain applicable booking, Café, wallet and inventory writers. Keep callback intake safe and account for in-flight financial activity. Confirm the freeze also covers the direct Render hostname and old frontend and mobile clients. Capture the live artifacts, role/ACL baselines, timestamp and WAL LSN after drain. Create the approved recovery point, then verify the exact project, branch, timestamp/LSN, retention and representative schema and aggregate checks through read-only historical inspection. Stop if the drain or recovery point cannot be proven. [Neon recovery verification](https://neon.com/docs/postgres/backup-restore/branch-restore)
3. Under the verified freeze, apply the Inventory runtime script and adjustment registration. Recheck the two completed Customer steps against the live signatures above and skip their apply scripts. Apply the Chatbot approval-column grant, with inference disabled, and verify each result before continuing. With old payment writers fenced, apply the payment lifecycle migration and run its read-only verification and pending cohort checks. The last two role migrations run in step 5. Confirm the pinned old runtime can still read the changed schema during the freeze. [Payment lifecycle and recovery gates](payment-lifecycle-release.md)
4. Bring up the exact backend candidate with the corrected restricted credential while affected traffic remains protected. Confirm startup, connection isolation, `/api/health` and the fulfillment projection. Stage the matching Vercel candidate against that backend and verify the Transactions and POS restrictions before any fulfillment grants become active. Keep old clients from reaching the affected workflows during the transition.
5. Permit only the authorized Super Admin to use Staff Management during the cutover. Move the Cashier to `CAFE_OPERATOR` only, then verify there are no unapproved Inventory role members. Add the four standard fulfillment grants through the audited role editor. Apply the adjustment role migration and then the managed-union migration. Verify the 11/21/28 grant sets, account separation, unchanged protected Admin grants, no unexpected role memberships, and exact runtime column and routine privileges.
6. Verify approved read-only Staff and Admin workflows and refreshed permissions through the paired applications. Exercise allowed and denied status mutations, provisioning/setup replay, adjustments and export authorization in isolation. In production check the route and scope through read-only requests, including denied financial screens and absence of financial fields on fulfillment responses. The designated Admin manually provisions Inventory through Staff Management once the paired release passes. Confirm the account sees only its assigned grants after setup and sign-in. Reopen affected traffic only after those checks and the callback backlog review.

### Apply and rollback checksums

| Path under `backend/database` | SHA-256 | Session approval |
| --- | --- | --- |
| `proposals/20261231_integration_inventory.sql` | `d41b1d6d614e532030ecbfafe2ba7b00fd5e879a347b7d5c43fc33c1e8872e3f` | `fitpod.team_integration_approval=apply-inventory` |
| `migrations/20261230_m05_adjust.sql` | `1b29b08ce7be7e12c99039923eab2a43df504d67c91e0dd3f16127bc837d80aa` | `fitpod.m05_approval=apply-adjust` |
| `proposals/customer_password_recovery.sql` | `1bc53cd4e421746b757bbaacfaf75234a05cef690afe32903fd5943d4b91fd09` | Reviewed owner execution after target verification |
| `proposals/20261231_integration_customer_management.sql` | `1fd5dd79bcd3895adf7c74046368f97ebc772390e1164acbb0b3defa8db5d692` | `fitpod.team_integration_approval=apply-customer-management` |
| `migrations/20261226_add_chatbot_external_ai_authorization.sql` | `90bd261e3ee3598cca60252233ffc2b930cc6e3a0b817dac0c8c4d3625bebcb7` | `fitpod.team_integration_approval=apply-chatbot-authorization` |
| `../migrations/20270101_payment_lifecycle.sql` | `b46f9410dd1285e4544433f956308ff63d4157cd8c6289f4d3cb1c6cffee29ea` | `fitpod.team_integration_approval=apply-payment-lifecycle` |
| `migrations/20261230_m05_adjust_role.sql` | `f43ccec5f4a1b00cbfd44ecc6dc6921ec557c9ca31bedecdd63f547445d38166` | `fitpod.m05_approval=apply-adjust-role` |
| `proposals/20270101_cafe_staff_operational_union.sql` | `37745d380b87e02bd018dc7abcab79d1b93ff3b24fbb2467d531763c42d36085` | `fitpod.team_integration_approval=apply-cafe-staff-union` |
| `proposals/20270101_cafe_staff_operational_union_rollback.sql` | `8fdbfb8e7bca94ad0bb08603c62f5fe6d399cfcb9535267f7e5c1522fdee72bf` | `fitpod.team_integration_approval=rollback-cafe-staff-union` |
| `proposals/20270101_retire_legacy_admin.sql` | `9a5983e442fd8862fc348e17153687f8f76aeba3efb51924ba41e3ea52c65cb6` | Separate `fitpod.team_integration_approval=retire-legacy-admin` |

### Failure and rollback

The reviewed Customer recovery prerequisite is forward-retained. Its rollback path is to keep the recovery table and session columns, close activation, revert Customer Management access, and verify older readers. Dropping these columns or recovery data would invalidate the rollback assumptions.

| Rollback path under `backend/database` | SHA-256 |
| --- | --- |
| `proposals/20270101_cafe_staff_operational_union_rollback.sql` | `8fdbfb8e7bca94ad0bb08603c62f5fe6d399cfcb9535267f7e5c1522fdee72bf` |
| `rollbacks/20261230_m05_adjust_role.sql` | `1aeb0f9cb4ee03fd079f31efc0b46d1607a392168493e2c202b6194cf67e9f5d` |
| `payments/rollback_20270101_payment_lifecycle.sql` | `eb0588c6f116b49bf73261a4bcb8daf89b8bcfdf4619a746d98c1d0df90883f1` |
| `rollbacks/20261226_add_chatbot_external_ai_authorization.sql` | `bfe6e1f42a43e9d2ebbdabeca69d04fb153316d286db4b4eef5d2cd561aec808` |
| `proposals/20261231_integration_customer_management_rollback.sql` | `c05304af69d65332c25d212690ccb1640df33d25cc14929dffa9c923f968235f` |
| `rollbacks/20261230_m05_adjust.sql` | `cb53bdc7c9b952e116f94eba210badbe29d30600d405bd828fe5445381cc35cd` |
| `proposals/20261231_integration_inventory_rollback.sql` | `68993ba886a719dd697efa851b8cf5e5df4ce627e688de0d18c8daa22740b3ca` |

Keep ingress protected. Roll back a failed open transaction and record which earlier scripts committed. Restore the recorded role assignments through Staff Management while the compatible backend is available. Remove new managed-union assignments before its guarded rollback. Remove the Inventory fulfillment grants and controlled adjustment per the reverse dependency order, before restoring old applications to public traffic. Suspend the Inventory account if the release is withdrawn after manual creation. Preserve its identity and audit trail.

Restore the pinned healthy Render artifact and Vercel production artifact only after verifying their startup configuration and compatibility with remaining schema. Do not reactivate the failed Render artifact. Keep the Customer Management allowlists and external inference off until verified. Use the existing rollback SQL to remove new access in reverse dependency order, preserving Inventory history, customer recovery schema and session versions, Staff profiles and audit history, and Chatbot approval metadata. If database state has diverged from a rollback guard, use reviewed forward recovery or restore to a separate branch for reconciliation. Production point-in-time restore needs specific recovery approval because later writes can be lost. [Existing migration and rollback references](team-integration-migrations.md)
