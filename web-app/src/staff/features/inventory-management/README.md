# Module 05 — Inventory Staff interface

The Staff Portal opens `/staff/inventory` with read-only Neon records. The authenticated endpoint `GET /api/staff/inventory/samples/:page` reads the canonical public Inventory projection and `public.recipe_items`. The `m05_demo` schema is retained only for isolated disposable tests; it is not a live Staff fallback.

The Staff Portal no longer reads browser-local inventory. Saved browser records remain untouched.

The separate preview in `web-app/tests/inventoryPreview.jsx` uses sample data in memory. It resets on refresh. Live recipe writes remain separate from the read-only sample view.
