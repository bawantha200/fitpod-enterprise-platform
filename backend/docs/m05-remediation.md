# M05 corrective review for Bawantha

Review only. Shared execution and any role assignment need separate owner decisions.
Subodha fast-forwarded from baa25e393687fd70057abf9b1d581bd04eaa74fb to origin/main
d8a06fb6b48c645ad162f1850f00b15747c41b65 without conflicts. No shared database was used.

## Owner decisions and execution order

1. Confirm the target is fitpod_db on br-green-sunset-ao1gag58 in the shared development environment. Stop on any uncertainty about production, schema or identity. Do not run historical migration or rename scripts. Verify every file against [SHA-256 manifest](../database/checks/20261230_m05.sha256) from backend/database. Use psql with ON_ERROR_STOP and a dedicated migration principal. Keep owner credentials out of the app.
2. Pause writes, capture a recovery point and run [read-only review](../database/checks/20261230_m05_review.sql) before and after each change. Compare eight relation counts and fingerprints, constraints, effective column privileges, function ACLs and role counts. Require complete mappings, no duplicate labels, matching units, nonnegative stock, unique ingredient pairs, the exact g/ml/pcs check, numeric scale 3 and canonical UUIDs. Stop on drift. Check default privileges, schema ownership and role memberships separately. The runtime must inherit, lack ownership, elevated privileges and direct Cafe catalogue edits. The new role and function must be absent before installation.
3. **Runtime approval** requires the table owner with schema CREATE, grant options and CREATEROLE. In a fresh approved session set fitpod.m05_approval to 'apply-runtime' and run [runtime forward](../database/migrations/20261230_m05_runtime.sql). The new NOLOGIN role grants only listed columns and function execution to fitpod_shared_runtime. It adds supplier reads, metadata and movement inserts, quantity and cost maintenance. The unit foreign key replaces the fixed unit check. The historical projection, mappings and movements remain in place. Inspect the function owner and search path. Reject unexpected EXECUTE privileges. Verify no new permissions on payments, booking, customers or wallets.
4. **Cafe owner review** is needed before enabling recipe writes. The restricted function links by unique active-category Cafe item name when there is no recipe. For unmatched names it creates an unavailable, zero-price item using the first active recipe category by UUID. Confirm this category selection and zero-price policy. Existing items retain names, availability, prices and IDs. No change to walk-in or paid order business rules is proposed.
5. **Permission registration** requires a Staff migration principal with permission insertion rights. Require the report read permission and an absent export code. In a separate approved session set fitpod.m05_approval to 'apply-export' and run [registration](../database/migrations/20261230_m05_export.sql). Verify one active export code and zero new role assignments. Do not run the older operator-wide proposal. Only after explicit business approval should an administrator assign export to a reviewed role with report read access. Check read-only and export-enabled sessions separately.
6. Before enabling the app, compare unchanged fingerprints and validate the eight GET pages under authorized test roles. Do not run mutation tests on shared data. Rehearse writes on a disposable copy. Once migration checks pass, enable the compatible source revision. Never start the live application as the owner.
7. To roll back, stop entry traffic and revert the app first. Require no approved export assignments or downstream permission references. Use 'rollback-export' for [permission rollback](../database/rollbacks/20261230_m05_export.sql). Require no material using a unit outside g/ml/pcs, no additional memberships or dependencies on the new role or function and unchanged object definitions. Use 'rollback-runtime' for [runtime rollback](../database/rollbacks/20261230_m05_runtime.sql). Use the corresponding migration principals and fresh sessions. Compare review output to preflight. Neither rollback reverses business transactions. Stop and reconcile new dependencies instead of deleting data.

## Changes and evidence

The application previously dispatched every non-wastage action to savePurchase. The new app.js wiring uses saveLiveInventory and shared entryValidation. The isolated writeInventory remains fixture-only. The authenticated POST path is /api/staff/inventory/entries/:action. The following checks ran with real Staff login cookies and a restricted PostgreSQL login in m05InventoryPublic.postgres.test.js. Each action also rejected missing sessions, insufficient permissions and malformed bodies.

| Scope | Correction and observed result |
| --- | --- |
| categories | Persisted metadata used by the new material |
| units | Accepted scoop, rejected case duplicate and used the new unit |
| materials | Created a UUID, mapping, opening quantity and adjustment |
| updateMaterial | Persisted minimum stock of 3 without replacing the stock balance |
| setActive | Disabled and reactivated material. Inactive ingredient rejected |
| restock | Weighted cost changed from 2 to 3. Replay rejected. Chrome confirmed stock after reload through the API |
| recipes | Saved a Cafe-backed ingredient list. Duplicate rejected |
| updateRecipe | Changed quantity to 2 under the same Cafe ID |
| usage | Two servings deducted four units. Duplicate and shortfall rejected |
| Reads | liveInventory reads lookup data, supplier and canonical movements. Eight page reads succeeded |
| Purchases | savePurchase orders locks, accepts omitted invoice, serializes invoices. Concurrent two-line receipt posted once, total 18. Later invalid line rolled back |
| Wastage | saveWastage locks before reading historical cost. Duplicate and competing deductions guarded. Loss 54 |
| Movements | Signed movements reconciled to closing stock of 1 before the browser restock |
| Staff | Catalogue, menu and permission classification aligned. The forward registration closes the disposable mismatch. Revoking export denied a fresh server check |
| Cafe | cafePayment.postgres.test.js confirms settlement deduction, no extra completion deduction, refund handling and one winner across competing multi-item orders |
| Reports | Stock and loss values preserve cents. Filtered CSV, Excel and PDF/ZIP content tested. Staff UI requires both grants and rechecks before download or print |

The server authorizes the built-in export actions. A user able to view report data can still copy displayed information. Report viewing remains a financial read capability.

## Qualification

- PostgreSQL 18.3 on loopback. Forward, rollback and reapply preserved all eight table fingerprints. The combined Staff, Cafe, Inventory and headless Chrome run passed 8, failed 0, skipped 0. The Staff HTTPS fixture uses Vite's bundle loader so the existing CommonJS LAN profile can load. No product startup settings changed.
- Full backend run with inert default URL and local Staff fixtures passed 931, failed 21, cancelled 1 and skipped 7. These include parent and child results. The Staff RBAC timeout passed in the focused run. Isolated Neon-only Booking, cancellation and group wallet tests require a separate TEST_DATABASE_URL unavailable here. The synthetic booking baseline returned 42501 instead of 22P02. The existing audit SQL failed its byte check. Direct social login had no fixture URL in the broad run and produced zero successful logins instead of one in a dedicated local rerun on both revisions. No authentication code changed.
- Optional Admin and Booking PostgreSQL rerun passed 26, failed 5, skipped 0. The same failures reproduced on the original revision (25 passed, 6 failed). They covered Admin reporting access-pass metadata and browser authorization, booking enforcement permissions and migration evidence. No historical evidence was rewritten.
- The formerly optional temporary-table purchase test now uses the disposable canonical fixture instead of the application connection. Both purchase tests passed, with no failures or skips.
- Original backend archive run passed 872, failed 69 and skipped 7. The archive lacked some sibling files and local settings. Do not infer regression counts by subtracting totals. The Staff registration mismatch reproduced before correction.
- Web clean npm ci succeeded in a temporary checkout after Windows locked lightningcss. Missing dependencies were copied back. Final web tests passed 291, failed 0, skipped 0. Production build passed with a chunk-size warning. Four unrelated ESLint errors in adminMenu.js, admin/routes.jsx and CustomerMobileLayout.jsx reproduced on main. The broad Chrome script stopped at customer sign-in on both revisions. The focused Inventory Chrome test passed.
- Mobile clean dependency run passed 134, failed 1, skipped 0. The unchanged cafePayhereHandoff VM test could not parse an export. Mobile LAN, booking, wallet, authentication and chatbot tests were included. No native APK verification or rebuild was performed.
- No shared or production execution, live payments, deployment or role assignment. No Booking, Wallet, PayHere, CMS, chatbot, mobile or Cafe runtime source changed. Existing local files are excluded from the commits. These checks do not establish end-to-end shared environment readiness.
