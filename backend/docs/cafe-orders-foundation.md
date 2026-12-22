# Cafe order backend foundation

This document describes the Stage 7B API proposal. The SQL in
`migrations/20261215_cafe_order_foundation.sql` is for review only and has not
been run against any database. The supplied schema export did not include
constraints, defaults, indexes, or complete DDL, so compare this migration with
an approved current schema export before applying it.

## API

Successful responses use `{ "success": true, "data": ... }`. Errors use the
existing application error middleware.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /api/cafe/orders` | shared Customer bearer auth | Create an order from `items: [{ menuItemId, quantity }]`, optional `pickupAt`, `note`, and `paymentMethod`. The API reloads selling prices and availability from the menu tables. |
| `GET /api/cafe/orders/my` | shared Customer bearer auth | List only the authenticated customer's orders. |
| `GET /api/cafe/orders/:orderId` | shared Customer bearer auth | Read an order only when it belongs to the authenticated customer. |
| `GET /api/cafe/staff/orders?bucket=incoming\|history` | shared Café Staff auth | Read active or finished orders; optional status and pagination filters are supported. |
| `GET /api/cafe/staff/orders/:orderId` | shared Café Staff auth | Read order details. |
| `POST /api/cafe/staff/orders/walk-in` | shared Café Staff auth | Create a walk-in order from `customerName`, optional `customerPhone`/`notes`, and menu item IDs/quantities. The authenticated Staff ID is recorded. |
| `PATCH /api/cafe/staff/orders/:orderId/status` | shared Café Staff auth | Change status using a server-validated transition; optional `note` records rejection/status context. |
| `GET /api/cafe/admin/orders` | shared Admin auth | Read orders, with optional status, order type, date range and pagination filters for management/reporting. |
| `GET /api/cafe/admin/orders/:orderId` | shared Admin auth | Read order details. |
| `GET /api/cafe/admin/reports` | shared Admin auth | Aggregate report data for a bounded date range, period/granularity, IANA time zone, optional category UUID, and optional `mobile`/`walk_in` source. Returns summary counts, completed-order sales, average completed order value, trend, category/item/source/hour breakdowns, and order rows. |

Report period requests use `from`, `to` (ISO 8601 instants with an exclusive end),
`periodType`, `periodLabel`, `granularity`, and `timeZone`. The server accepts 1–366
local calendar days and validates granularity against the selected period. Sales,
category/item sales, and average order value are derived from saved order-item
selling-price snapshots for completed orders only. Pending sales include active
orders for continuity with the current report definition. The report does not read
`unit_cost` or `total_cost`, and it does not calculate profit or margins.

The API reuses `requireCustomerAuth`, `requireCafeStaffAuth`, and
`requireAdminAuth`. Menu/category public and Admin routes keep their existing
access behavior.

## Pricing and lifecycle

Order prices are loaded from `cafe_items.selling_price` while the item rows are
locked for the transaction. Unavailable and soft-deleted items are rejected.
The service calculates the total with exact decimal arithmetic using the
database's selling-price precision and stores each unit selling-price snapshot
in `order_items.unit_price`. The order row
starts `pending` for Customer orders and `accepted` for Staff walk-in orders,
matching the current frontend mock workflow. Status changes and their notes are
stored in `cafe_order_status_history` in the same transaction as the update.

`unit_cost` and `total_cost` are not derived from selling price or guessed from
inventory. The migration makes those existing fields nullable, preserves any
old values, and creates new orders with NULL cost values until Module 05
provides an approved cost source.

## Payment handoff still needs agreement

Customer order creation returns the order ID, display order number, selling
total, selected payment-method context, and current order status. It does not
call a payment endpoint, read a wallet, mark an order paid, create a payment
record, or issue a refund. The order is initially `pending` while the Payment
module contract is unresolved.

Before connecting the Customer Confirm Order UI, agree with the Payment owner
on: whether order creation precedes or follows payment authorization; how the
order reference and amount are handed off; retry/idempotency behavior; how a
verified payment result is returned and authenticated; how payment failure or
abandonment affects the order; and which module owns cancellation/refund status
coordination. No callback or sequencing contract is assumed here.

## Customer cancellation and booking association

Customer cancellation is not exposed by the order API. The order flow carries a
payment-method selection as context only, and there is no agreed payment state,
refund action, or coordination contract. A Customer cancellation endpoint must
wait for the Payment owner to define how unpaid, pending-payment, and confirmed
payments affect order status and whether or when a refund is required. Existing
Staff lifecycle transitions are not a substitute for that Customer contract.

The order API accepts a pickup timestamp, not a booking ID. The reviewed
`cafe_orders` schema information and current order DTO do not establish a
booking foreign key or validation API. Checkout may use the start time of an
upcoming booking as a pickup-time choice, but the Café order does not persist or
claim a booking association. Add that capability only after the database owner
and Booking owner agree on the target table/key, referential rules, access
checks, and order API contract.

## Migration review points

The migration extends the exported `cafe_orders`/`order_items` structures with
order number, payment context, pickup time, notes, item/category snapshots, and
status history. It adds non-destructive FK/check constraints as `NOT VALID` so
existing rows are not scanned or rewritten during constraint creation; new
rows are constrained. It also adds defaults and query indexes. Verify the
actual current constraints and column types first, especially existing keys,
identity columns, order type/status values, and any payment-owned references.

No schema migration or live database verification was performed for Stage 7B.
The reporting queries rely on the proposed `order_items.item_name`,
`order_items.category_id`, `order_items.unit_price`, and order `order_number`,
`order_type`, `status`, and `created_at` fields. The supplied schema export did not
establish that the proposed order migration is applied; review and approve the
actual schema before running these queries against a configured database.
