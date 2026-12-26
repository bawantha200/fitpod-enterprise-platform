# Café Wallet payment handover

## Delivery boundary

Module 03 supplies customer presentation only. Payment is disabled. No Café financial endpoints are registered by this work. The names and fields below are proposals for agreement. The only production binding is `transport` in `src/customer/features/payment/services/cafePaymentAdapter.js`. Leave it null until the backend and order owners approve and qualify settlement. Never connect the legacy simulated services.

| Owner | Required integration |
| --- | --- |
| Café | Create exactly one order using the current order API. From review or My Orders, pass only the persisted UUID to `paymentPath(order.id)` in `payment/models/cafeCheckout.js`. Agree on payability before and after acceptance. Keep order status separate from settlement. |
| Customer portal | Mount `payment/views/CafePayment.jsx` under CustomerLayout at `/customer/cafe/orders/:orderId/payment` with default checkout, and with `screen="confirmation"` or `screen="receipt"` for the corresponding suffix. Shared routes and viewport changes await approval. |
| Wallet | Preserve one validated `cafeOrderId` through Add Money and both fixed Wallet return URLs. Existing booking context takes priority. Return to the same checkout, re-read order and balance, require fresh confirmation. Never auto-pay or recreate the order. |
| Backend and database | Provide customer-scoped payment reads, atomic debit, durable intent reconciliation, ledger linkage and one successful settlement per order. Serialize rejection against debit. |
| Staff and backend | Rejection of an already-paid order triggers its Wallet refund exactly once. Preserve Staff Accept/Reject permissions. Agree on amount policy and handling of failed refunds. Customer web never calls a refund operation. |
| Module 03 owner | Register Admin permissions separately. Extend Wallet history only after explicit Café ledger classification exists. |

## Proposed customer API

Bind `read(id, {signal, intent})` and `submit(id, body, signal)` in the adapter using the authenticated customer client, bounded timeouts and fresh, non-cacheable reads. Read returns the JSON envelope. Project it immediately with `paymentEvidence`. Discard POST response bodies. No raw errors, credentials, order notes or participant data in UI state or logs.

**GET /api/cafe/orders/:orderId/payment** returns HTTP 200 with this shape. All identifiers below are UUIDs, amounts are positive LKR decimals with at most two fractional digits, and timestamps include a timezone.

~~~json
{
  "success": true,
  "data": {
    "orderId": "<uuid>",
    "orderStatus": "pending",
    "currency": "LKR",
    "totalAmount": "2500.00",
    "paymentMethod": "wallet",
    "paymentStatus": "UNPAID",
    "canPayWallet": true,
    "paymentVersion": "<uuid>",
    "payment": null,
    "refund": null,
    "intent": null
  }
}
~~~

- Allow checkout only for an eligible UNPAID or FAILED snapshot. PROCESSING stays unresolved. CANCELLED and terminal orders are closed to payment. No client deadline. Use existing GET /api/wallet for the authenticated LKR balance. Missing or invalid balances block payment.
- For PAID, REFUND_PENDING and REFUNDED set canPayWallet false. Require payment fields `paymentId, walletTransactionId, method="WALLET", currency="LKR", amount, paidAt`. The original settled amount must match the order total. The receipt uses backend identifiers only.
- For rejection refunds require `originalPaymentId, reason="STAFF_REJECTED", destination="FITPOD_WALLET"`. REFUND_PENDING requires status PENDING without a credit timestamp or ledger ID. REFUNDED requires status CREDITED plus `refundId, walletTransactionId, amount, currency="LKR", creditedAt`. The credit ID must differ from the debit ID. Show only the actual credit amount. Rejection alone proves no credit.

**POST /api/cafe/orders/:orderId/pay-wallet** accepts `{"idempotencyKey":"<uuid>","paymentVersion":"<uuid>"}`. Return HTTP 200 for settlement or 202 for processing, with `{"success":true,"data":{"orderId":"<uuid>","paymentStatus":"PAID"}}` or PROCESSING. Recheck ownership, version, eligibility, total and funds server-side. Bind the key to the customer, order and version. Replay identical requests safely and reject conflicting reuse. Commit debit, payment and ledger association together.

Always reconcile through GET after submission or interruption. For an outstanding intent send its key in the proposed `Idempotency-Key` read header. Only return `intent: {key, outcome: "NOT_SETTLED"}` when that exact attempt definitively cannot debit later. Absence, timeout or an unknown key cannot authorize a retry. The tab remembers only an intent UUID per order until resolution. Cross-tab, lost-storage and concurrent requests require server guarantees.

Errors use `{"success":false,"error":{"code":"<stable-code>"}}`. Use 401/403/404 for inaccessible orders, 409 for ORDER_CHANGED, ORDER_NOT_PAYABLE, ALREADY_PAID, PAYMENT_IN_PROGRESS or IDEMPOTENCY_CONFLICT, 422 for INSUFFICIENT_WALLET_BALANCE or WALLET_INACTIVE, and 503 for PAYMENT_UNAVAILABLE. No automatic POST retries.

## Qualification before activation

Verify duplicate submissions, late responses, changed totals, rejection races, confirmed credits and customer isolation on an approved isolated database. Verify the actual Wallet return after shared integration. Mocked UI tests prove neither financial settlement nor gateway behavior. For future history, request explicit CAFE_PAYMENT and CAFE_REFUND categories with cafeOrderId, paymentId and the linked credit/debit IDs. Never infer these from free text.

<details>
<summary>Proposed shared integration diffs for approval (not applied)</summary>

Paths are relative to web-app. No Wallet model, Café or Staff edits are proposed. The new helper rejects duplicate Café IDs and any URL containing a bookingId parameter. Both gateway paths remain fixed to Wallet. The existing booking branch takes priority.

~~~diff
--- a/src/customer/routes.jsx
+++ b/src/customer/routes.jsx
@@ -6,1 +6,2 @@
 import PaymentHistory from './features/payment/views/PaymentHistory';
+import CafePayment from './features/payment/views/CafePayment';
@@ -54,1 +55,4 @@
         <Route path="/wallet/history" element={<PaymentHistory />} />
+        <Route path="/customer/cafe/orders/:orderId/payment" element={<CafePayment />} />
+        <Route path="/customer/cafe/orders/:orderId/payment/confirmation" element={<CafePayment screen="confirmation" />} />
+        <Route path="/customer/cafe/orders/:orderId/payment/receipt" element={<CafePayment screen="receipt" />} />
--- a/index.html
+++ b/index.html
@@ -13,1 +13,1 @@
-        const customer = /^\/(login|customer\/(login|home|invitations(\/[^/]+)?|booking\/new|bookings(\/[^/]+(\/(success|group|payment|receipt))?)?)|wallet(\/history)?)\/?$/i.test(location.pathname)
+        const customer = /^\/(login|customer\/(cafe\/orders\/[^/]+\/payment(\/(confirmation|receipt))?|login|home|invitations(\/[^/]+)?|booking\/new|bookings(\/[^/]+(\/(success|group|payment|receipt))?)?)|wallet(\/history)?)\/?$/i.test(location.pathname)
--- a/src/customer/layout/CustomerLayout.jsx
+++ b/src/customer/layout/CustomerLayout.jsx
@@ -26,1 +26,2 @@
   const wallet = /^\/wallet(?:\/history)?\/?$/i.test(pathname);
+  const cafePayment = /^\/customer\/cafe\/orders\/[^/]+\/payment(?:\/(?:confirmation|receipt))?\/?$/i.test(pathname);
@@ -64,1 +65,1 @@
-            aria-current={(bookings ? to === '/customer/bookings' : wallet ? to === '/wallet' : to === pathname + hash) ? 'page' : undefined}>{content}</Link>
+            aria-current={(bookings ? to === '/customer/bookings' : cafePayment ? to === '/cafe-order' : wallet ? to === '/wallet' : to === pathname + hash) ? 'page' : undefined}>{content}</Link>
@@ -72,1 +73,1 @@
-          <strong>{pathname.startsWith('/customer/invitations') ? 'Invitations' : bookings ? 'My Bookings' : pathname === '/customer/booking/new' ? 'New Booking' : wallet ? 'Wallet' : 'Home'}</strong>
+          <strong>{pathname.startsWith('/customer/invitations') ? 'Invitations' : bookings ? 'My Bookings' : pathname === '/customer/booking/new' ? 'New Booking' : cafePayment ? 'Café payment' : wallet ? 'Wallet' : 'Home'}</strong>
--- a/src/customer/features/wallet/views/pages/WalletPage.jsx
+++ b/src/customer/features/wallet/views/pages/WalletPage.jsx
@@ -5,1 +5,2 @@
 import { validId } from '../../../bookings/models/booking';
+import { cafeReturnId, paymentPath } from '../../../payment/models/cafeCheckout';
@@ -59,1 +60,2 @@
   const bookingId = params.get('bookingId');
+  const cafeOrderId = cafeReturnId(params);
@@ -61,1 +63,7 @@
   const messages = <>
+          {cafeOrderId && <div className="my-4 rounded-2xl border border-white/10 bg-[#151515] p-4 text-sm">
+            <p>Adding money does not pay the order. Return to review the current total.</p>
+            <Link className="mt-3 inline-block font-bold text-[#B6FF00]" to={paymentPath(cafeOrderId)}>
+              Return to Café payment
+            </Link>
+          </div>}
--- a/src/customer/features/wallet/viewmodels/useTopup.js
+++ b/src/customer/features/wallet/viewmodels/useTopup.js
@@ -3,1 +3,2 @@
 import { validId } from '../../bookings/models/booking';
+import { cafeReturnId } from '../../payment/models/cafeCheckout';
@@ -165,1 +166,3 @@
-      const bookingId = new URLSearchParams(window.location.search).get('bookingId');
+      const params = new URLSearchParams(window.location.search);
+      const bookingId = params.get('bookingId');
+      const cafeOrderId = cafeReturnId(params);
@@ -166,1 +169,1 @@
-      if (validId(bookingId)) {
+      if (validId(bookingId) || cafeOrderId) {
@@ -169,1 +172,2 @@
-          url.searchParams.set('bookingId', bookingId);
+          if (validId(bookingId)) url.searchParams.set('bookingId', bookingId);
+          else url.searchParams.set('cafeOrderId', cafeOrderId);
~~~

</details>
