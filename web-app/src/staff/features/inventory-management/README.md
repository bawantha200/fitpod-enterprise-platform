# Module 05 — Inventory Staff interface

The Staff Portal opens `/staff/inventory` with live Neon records. Authorized staff record purchases through `POST /api/staff/inventory/entries/purchases`. Each receipt groups movements by reference, storing the supplier in detail and the optional invoice in note. Stock and weighted average cost update together. The authenticated endpoint `GET /api/staff/inventory/samples/:page` reads the canonical public Inventory projection and `public.recipe_items`. The `m05_demo` schema is retained only for isolated disposable tests; it is not a live Staff fallback.

## Inventory Operations

| Screen | Staff workflow |
| --- | --- |
| Overview | Review active materials, shortages, recipe counts and recent activity. |
| Raw Materials | Search or filter ingredients and inspect stock, minimums, units, suppliers, unit costs, recipe use and movements. |
| Recipes | Review ingredients per serving, linked café items and missing or inactive ingredients. |
| Purchases | Save multi-item receipts with date, supplier and optional invoice. Search history, inspect line costs and track 30-day spending. |
| Stock & Movements | Review quantities, deliveries, wastage, usage and paid Cafe orders with the relevant permissions. |
| Wastage | Record material, quantity, reason and optional note. Review the recorder, time, cost and loss by reason. |
| Stock Alerts | Review active ingredients at or below minimum. Raw Materials and Purchases also display a restock notice until stock exceeds the threshold. |
| Inventory Reports | Review stock summary, purchases, wastage, movements, ingredient consumption and low stock. |

### Live saves

Purchases and wastage each commit stock and history together. Purchases use the weighted average of existing stock value and incoming cost divided by the new quantity. Receipt lines retain their original prices. Duplicate supplier invoices and repeated request IDs are rejected.

`POST /api/staff/inventory/entries/wastage` subtracts the discarded quantity and records the unit cost at the time of disposal. The server rejects inactive materials, insufficient stock and duplicate submissions. Reasons include expired, spoiled, spilled, preparation error, damaged and other.

The live handler also supports categories, units, materials, updateMaterial, setActive, restock, recipes, updateRecipe and usage. Apply the approved M05 runtime migration first. Use Record usage only for manual consumption. Paid Cafe orders consume stock at settlement. Recipe edits preserve the menu name, price and availability.

### Reporting and downloads

Reports require `operations.inventory_reports.read`. Printing and downloads additionally require `operations.inventory_reports.export`. The server checks both permissions again before export. The M05 forward registration adds no role grants. See backend/docs/m05-remediation.md for review requirements.

PDF, Excel and CSV use the selected report. The ZIP includes a PDF and workbook for each of the six reports, including empty reports. Material filters apply across reports. The date range applies to activity while stock summary and low stock use current levels. Filtered purchase totals include only matching receipt lines.

## Local inventory write prototype

The following workflow requires a separate inventory schema. The shared portal uses public records and leaves these writes disconnected.

Authorized Staff use `POST /api/staff/inventory/entries/:action` to add raw materials, record wastage, and create or update recipes in `inventory`. Each save returns the refreshed records. Wastage and stock deductions commit together. Recording recipe usage deducts a batch once and contributes to ingredient consumption. Recipe edits do not deduct stock.

For a fresh setup, apply the isolated inventory migration and then the writes migration. Load optional fixtures (m05-demo.sql then m05-demo-activity.sql) before the usage migration so categories are seeded. Next apply the usage migration, 20261223_staff_inventory_material_actions.sql and finally 20261223_staff_inventory_rename.sql. The final migration renames m05_demo to inventory. Reverse that rename before running older rollbacks.

The Staff Portal no longer reads browser-local inventory. Saved browser records remain untouched.

The separate preview in `web-app/tests/inventoryPreview.jsx` uses sample data in memory. It resets on refresh. The live Caf? inventory tables are separate.
