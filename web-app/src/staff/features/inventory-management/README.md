# Module 05 — Inventory Staff interface

The Staff Portal opens `/staff/inventory` with read-only Neon records. The authenticated endpoint `GET /api/staff/inventory/samples/:page` reads only the isolated `m05_demo` schema. The two SQL fixtures under `backend/database/fixtures` define the sample inventory and its matching transaction history. They are already applied on shared Neon.

The Staff Portal no longer reads browser-local inventory. Saved browser records remain untouched.

The separate preview in `web-app/tests/inventoryPreview.jsx` uses sample data in memory. It resets on refresh. Live recipe writes remain separate from the read-only sample view.
