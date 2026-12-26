# M05 Inventory public-schema standardization

The reviewed M05 Inventory data is now retired from its legacy schema and is
served from the canonical public schema. The migration, canonicalization,
minimum read-only runtime grants, and post-retirement verification were applied
outside this repository audit. This document records the resulting contract;
historical SQL remains for fresh-clone setup and audit history only.

## Runtime boundary

`backend/src/modules/inventory/repositories/liveInventory.js` is the
production Staff reader. The existing endpoint remains
`GET /api/staff/inventory/samples/:page` for client compatibility, but the
application callback reads only the canonical public projection. The old
`sampleInventory.js` reader remains available only when an isolated test
explicitly supplies `readSamples`; it always reads `m05_demo` and is never a
live fallback. Staff identity, permission checks, page-level grants and the
Shared Staff gate remain unchanged.

All five migrated Inventory recipes use `public.recipe_items` as the single
canonical ingredient table. The approved name candidate links to its existing
Cafe item; the four unmatched names become unavailable Cafe items with zero
temporary price only under explicit migration approval. The old M05 recipe
item rows are retained as `inventory_recipe_items_backup` until acceptance.

Live report export is disabled for `operations.inventory_reports.read`; only a
separate `operations.inventory_reports.export` permission can enable it.

## Prepared table mapping

| Source evidence | Public target | Rule |
| --- | --- | --- |
| `material_categories` and `measurement_units` | `inventory_material_categories`, `inventory_measurement_units` | Preserve all 9 category and 3 unit records by their name primary keys; no source ID is fabricated. |
| legacy `raw_materials.id` (text) | `public.raw_materials.id` (UUID) plus `inventory_material_map.legacy_id` | Generate one UUID and retain a durable one-to-one mapping. Name conflicts fail closed. |
| raw material name/category/unit/unit cost/supplier/active/created_at | mapping source columns | Source uses text `category` and `unit` foreign keys, not `category_id`/`unit_id`; nullable supplier and `timestamptz` creation values are copied unchanged. |
| `stock.quantity`, `stock.minimum` | `raw_materials.current_quantity`, `minimum_quantity` | The public row is the one authoritative application balance; the source schema is retained. |
| standalone `recipes` | `inventory_recipes` | Preserve all five rows with generated public UUIDs and legacy text IDs as retained migration metadata. |
| standalone `recipe_items` | `public.recipe_items` | Link all fifteen ingredient rows to the approved/existing or newly created Cafe item UUIDs. |
| `movements` | `inventory_movements` | Preserve all thirty rows, source ID, purchase/adjustment/order/wastage/usage kind, sign, reference, quantity, detail, nullable note, actor, recorded unit cost and exact source timestamp text. No timezone is invented and missing historical cost remains null. |
| possible Cafe name matches | `inventory_recipe_cafe_candidates` | Retain the approved candidate and four unmatched records as migration evidence; no automatic name mapping is performed. |

The verified source schema is `inventory`. Lookup tables contain only their
name text primary key; the preflight and migration accept
the same psql variable (`-v m05_source_schema=inventory`) and reject any other
schema. The migration validates the real category/unit text contract,
destination UUID structures, constraints and empty destination data before it
can proceed. The verified counts (9 categories, 3 units, 13 materials, 13
stock rows, 5 recipes, 15 ingredients and 30 movements) are checked inside the
transaction.

## Files and execution boundary

- `database/migrations/20261225_m05_inventory_public.sql` is the historical
  transactional migration used by a fresh clone before canonicalization.
- `database/migrations/20261225_m05_inventory_canonicalize.sql` is the
  historical forward consolidation that renamed the projections, retained the
  recipe-item backup, and made `public.recipe_items` canonical.
- `database/rollbacks/20261225_m05_inventory_public.sql` is historical and
  must not be run against the retired live schema.
- `database/checks/m05_inventory_public_preflight.sql` and
  `m05_inventory_public_verify.sql` are historical read-only checks for a
  fresh-clone rehearsal.
- `database/checks/m05_inventory_public_grants.sql` records the applied
  minimum column-level SELECT grants; it is an audit record, not a deployment
  command.

The completed live state is `inventory_material_categories`,
`inventory_measurement_units`, `inventory_material_map`, `inventory_recipes`,
`inventory_movements`, `inventory_recipe_cafe_candidates`,
`inventory_recipe_items_backup`, and `inventory_migration`, with
`public.recipe_items` as the sole active ingredient table. The old schema was
removed and post-retirement verification reported 13 materials, 15 recipe
ingredients and 30 movements.

`/inventory/samples` uses `fitpod_shared_runtime`; `/inventory/recipes` uses
  `fitpod_staff_runtime`. The applied read-only grants give both only the
required reads on `raw_materials`, `inventory_material_map`, `inventory_movements`
and existing `public.recipe_items`. This document does not claim any new write
grant. It does not grant candidate-table, source
schema, migration-marker, category/unit-audit, write, sequence, role, grant or
owner privileges, and does not change `fitpod_staff_app` membership.

## One-time review procedure

1. Run the read-only preflight against `fitpod_db` / branch
   `br-green-sunset-ao1gag58` with `-v m05_source_schema=inventory`; retain the
aggregate counts, column types, constraints and destination dependency list.
2. Review the four unmatched recipes and the single unverified Cafe candidate.
   Do not create mappings merely from names.
3. Approve the migration and minimum grants separately. Run verification for
   all seven source datasets, exact material metadata, stock quantities, recipe
quantities, movement actor/note/cost/timestamp provenance, orphan rows and
   pending/approved mappings.
4. Keep `m05_demo` fixtures for isolated tests. Do not point production Staff
   routes back at that schema.

5. After explicit candidate, zero-price and migration approval, run
   `database/migrations/20261225_m05_inventory_canonicalize.sql`. It renames
   the retained M05 metadata tables, keeps the old recipe-item rows in
   `inventory_recipe_items_backup`, and makes `public.recipe_items` canonical.

The approved operator sequence is intentionally explicit and uses the existing
secure connection mechanism without embedding a URL or password:

```powershell
psql -v m05_source_schema=inventory -f backend/database/checks/m05_inventory_public_preflight.sql
psql -v m05_target=production -v m05_source_schema=inventory `
  -v m05_approval='fitpod_db:br-green-sunset-ao1gag58:m05-public-migration' `
  -f backend/database/migrations/20261225_m05_inventory_public.sql
psql -v m05_source_schema=inventory -f backend/database/checks/m05_inventory_public_verify.sql
psql -v m05_target=production -v m05_source_schema=inventory `
  -v m05_approval='fitpod_db:br-green-sunset-ao1gag58:m05-inventory-canonicalize' `
  -v m05_candidate_approval='fitpod_db:br-green-sunset-ao1gag58:m05-cafe-candidate' `
  -v m05_zero_price_approval='fitpod_db:br-green-sunset-ao1gag58:m05-zero-price' `
  -f backend/database/migrations/20261225_m05_inventory_canonicalize.sql
```

The applied read-only grants cover every column queried by `liveInventory.js`
and `recipeRepository.js`, including the `legacy_id` mapping key, while leaving
candidate/provenance/marker tables and default privileges untouched. Rollback uses the same
source parameter with `m05_target=production` and the distinct rollback
approval marker; it is not an automatic downgrade.

Credential rotation remains an operational database-owner action. Rotate the
approved restricted role secret in the existing secure loader, then restart the
backend; no source change, APK rebuild or schema migration is required.
