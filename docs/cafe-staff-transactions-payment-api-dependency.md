# Café Staff Transactions: Payment API dependency

The Staff Transactions page uses existing authorized Café order APIs for order records. It does not read Customer Wallet transactions and does not infer payment success from `paymentMethod`.

## Current order data used by the page

- Staff list: incoming and history buckets through the existing operational Staff Café order API.
- Staff detail: the existing Staff order detail API.
- The current order DTO provides order reference, customer display name, creation time, item snapshots and quantities, item unit prices, backend order total, order status, order type, and an optional selected payment method.
- `paymentMethod` is context supplied during order creation. It is not a payment result.

## Required Payment-owned contract (not currently available)

The Payment owner must provide an approved, read-only Staff-facing way to retrieve payment records associated with Café orders. The route and permission must be agreed with the Payment and Staff authorization owners; this document does not invent an endpoint or permission.

The agreed contract should specify:

- Request filtering by Café order identifier(s), with bounded pagination and/or date range for a transaction list.
- Existing Staff cookie/session transport support; no browser-visible token, Customer Wallet endpoint, or authentication bypass.
- An explicitly approved Staff permission. Existing `cafe.orders.read` can be reused only if the responsible owners approve it for this Payment data.
- A response containing only authoritative Payment data associated with each Café order: payment record/reference, authoritative state, method, amount/currency, payment date, and refund record/state/reference when present.
- The exact status vocabulary and which state represents successful, failed, pending, reversed, or refunded payment. Café must not infer these values.
- Ownership/visibility rules so Staff sees only payment records for Café orders they are authorized to view.
- Empty, unavailable, forbidden, conflict, and partial-result behavior, including stable error codes.
- Whether payment records are unique per order, may contain retries or partial payments, and how the API handles those cases.
- How the amount is tied to the backend-calculated Café order total after any approved Café discount.

Until this contract is implemented and authorized, the page displays an explicit integration-pending state. It prints an **order receipt** from Café order data only; it does not create a payment receipt.
