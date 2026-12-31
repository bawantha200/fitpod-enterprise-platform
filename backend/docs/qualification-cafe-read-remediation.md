# Qualification Café read remediation

Applied on 2026-12-30 to `fitpod_db` on `br-late-frost-aowmpi1h` in Neon project `young-morning-07785860`. The SQL connection confirmed both database and branch before the change. The server received the grants through a branch-scoped administrative transaction. The application continued using `fitpod_shared_runtime`.

- [Forward SQL](../database/remediations/20261230_qualification_cafe_reads.sql)
- [Rollback SQL](../database/remediations/20261230_qualification_cafe_reads.rollback.sql)

Both scripts are pinned to the reviewed qualification branch. Review the target and ACL baseline separately before adapting either script for another environment.

The pre-change recovery point was `2026-12-30T02:02:54.243Z` at WAL position `0/79CEEF8`. Neon reported a six-hour history window. A point-in-time schema comparison at that timestamp succeeded and returned an empty diff before the grant. Prefer the targeted rollback for an ACL change. The point-in-time recovery option expires with the history window.

Before the change, the shared runtime had no effective SELECT or write privileges on the five tables below. The table owner had its existing privileges. The Café runtime had table-level SELECT on all five tables and INSERT on redemptions. Those table ACLs were identical after the change.

| Table | Column-level SELECT granted to the shared runtime |
| --- | --- |
| `cafe_promotions` | All 16 current columns referenced by the existing `p.*` projection |
| `cafe_promotion_products` | `promotion_id`, `cafe_item_id` |
| `cafe_promotion_categories` | `promotion_id`, `category_id` |
| `cafe_promotion_customers` | `promotion_id`, `customer_id` |
| `cafe_promotion_redemptions` | The 15 columns in the order hydration query, including its `order_id` filter |

The transaction checked the expected SELECT privileges and verified that table-level SELECT and write privileges were absent. The post-commit audit matched the exact 37 columns and found no table-level SELECT, write privileges, or grant options for the shared runtime. Orders with `limit=101&offset=0`, Promotions, and Reports completed under the restricted role in a read-only transaction. All 29 focused tests passed, including System Admin denial on the Café business routes and existing Café Staff and Customer authorization.

The grants took effect without restarting the backend. The subsequent
[Phase 03 live regression](admin-rbac-phase-03.md) verified Orders, Promotions,
and Reports in the authenticated Super Admin browser.
