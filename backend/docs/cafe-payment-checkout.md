# Café checkout and verification

## Deployment boundary

Hold deployment for owner approval. Use the same authorized PostgreSQL 16+ development schema administrator throughout. The local test substitutes only fixture identities and the loopback target for deployment guards. It cannot prove Neon default grants, role administration, endpoint TLS or hosted network access.

1. Take a restore point, pause order writers and gateway callbacks, and coordinate all clients. Run `backend/database/cafe/01-prerequisites.sql` read-only. Compare order counts and shared grants with the baseline. Review inherited and column grants, default permissions, RLS and active connections. Stop on drift. Ensure the administrator owns the objects, can create roles, transfer function ownership and administer schema privileges.
2. Run `backend/database/cafe/02-roles.sql` once. The dedicated LOGIN starts without a password. Keep fitpod_cafe_ledger NOLOGIN. Do not provision the application credential until verification passes.
3. Execute `backend/migrations/20261227_cafe_payments.sql` once. It takes exclusive locks and rejects repeat or partial installations. Do not bypass guards.
4. After explicit approval of the shared writer cutover, execute `backend/database/cafe/04-permissions.sql`. It temporarily permits the administrator to assume the ledger role for function ownership transfer. It revokes shared order writes and commits. The original `backend/database/checks/cafe-payment-owner-review.sql` remains a review artifact ending in ROLLBACK. Do not execute it as part of deployment.
5. Run `backend/database/cafe/05-verify.sql` read-only. Check historical counts. Have the owner provision the dedicated password securely outside SQL history. Test restricted operations and denied writes with synthetic accounts on an approved staging target before reopening traffic.

On any failure stop and roll back any open failed transaction. Only after step 3 and before step 4, while writes remain frozen, use `backend/database/cafe/06-rollback-before-grants.sql` to remove the unused schema additions. It retains the roles and refuses to run after the grant cutover or financial activity. After cutover, freeze writes, reconcile external activity, and arrange owner-reviewed forward recovery or a restore to a separate branch. Never replay unverified charges.

## Protected startup

Keep DATABASE_URL, FITPOD_BOOKING_DATABASE_URL and FITPOD_BOOKING_PUBLISHER_DATABASE_URL. Add FITPOD_CAFE_DATABASE_URL for fitpod_cafe_runtime with the approved direct endpoint, sslmode=verify-full and channel_binding=require. The Windows local setup script accepts -IncludeCafe. It creates a new protected bundle. Keep exactly one runtime bundle in the LAN launcher directory and archive the earlier bundle securely outside that directory. USB users must register the new bundle path. Never put a URL on the command line.

Existing three-variable bundles can start the backend but cannot enable restricted Café operations by themselves. Menu reads still use the shared pool. Orders, walk-ins, history and reports require the new runtime. Preserve Staff settings and verify old app versions are retired before the shared write revocation. The backend remains responsible for validating external gateway evidence.

## Historical review

The inspected 13 orders include ten legacy pre-orders (seven pending) and three walk-ins. Staff with order read access use Order History → Legacy review (bucket=legacy). A pre-order without a checkout key stays outside paid preparation. Walk-ins retain their workflow.

For each pending order, record the order number, customer, total and timestamp in an access-controlled reconciliation case. Finance and the Café owner compare the original gateway settlement and Wallet ledger by identity, amount and reference. Method selection is insufficient. Leave unresolved orders on hold. Obtain sign-off for each outcome including customer contact, any refund or closure. Use a separately reviewed transactional correction with duplicate checks and an audit trail for proven historical settlements. Never manufacture a checkout key, recharge a customer or bulk-close orders. Reconcile totals and review the queue again.

## Financial records and stock

Each attempt is a payments row of type CAFE_ORDER. A verified PayHere cancellation has FAILED status and a timestamp exposed as cafe_cancelled_at by the restricted view. After the [shared payment cutover](payment-transition-20261229.md) this alias reads and writes payments.cancelled_at. An order cancellation alone does not establish the financial outcome. A refund retains SUCCESS and adds a linked Wallet CREDIT. Inventory movements record recipe consumption and reversal. The 12 items without recipes retain menu availability flags only. They have no ingredient-level stock guarantee.

The inspected active offer was a code-gated fixed LKR 1.36 discount for all customers on three product targets and one category. The server reads current eligibility, counts overlapping targets once, checks limits, snapshots the quote and reserves redemption. Settlement redeems and rejection releases it. Never hard-code the observed offer.

## Checkout

1. POST /api/cafe/orders with an authenticated customer session, a stable checkoutKey (16–80 alphanumeric, underscore or hyphen), items containing menuItemId and quantity, a zoned future pickupAt, optional note and paymentMethod (wallet or online). Reuse the key for transport retries of the same cart. Changing the payload under that key returns a conflict. The order returns an authoritative snapshot before confirmation. Supply optional promoCode at checkout. Review the server discount and final amount.
2. POST /api/cafe/orders/:orderId/payment with action pay, channel web or mobile and previous equal to the last server paymentReference (null initially). A repeated confirmation cannot create a second active attempt. After a terminal failure, explicitly confirm again with the failed reference. The server never accepts the client total or client settlement state.
3. GET /api/cafe/orders/:orderId after every submission and on timeout. My orders uses GET /api/cafe/orders/my. Only a verified paid order has a receipt. Unresolved payments must be checked against the original reference. Never replay a charge because of a timeout or redirect.
4. Use action cancel with the current reference to cancel before payment. Cancelling an in-flight order stops fulfillment and keeps payment pending until the gateway reports a result. An expired pickup cannot be charged by the Wallet. A late verified online payment for a cancelled, expired or unavailable order is credited to Wallet. Signed declines and gateway cancellations allow explicit retry on an open order.
5. Staff sees verified pre-orders and existing walk-ins. Accept, prepare, mark ready and complete through existing role-gated actions. Rejecting a paid pending order restores the recorded materials and credits Wallet exactly once. Both PayHere and Wallet rejections use Wallet credit. No card reversal is requested.

## Sandbox checks

Configure PAYHERE_SANDBOX=true, PAYHERE_MERCHANT_ID, PAYHERE_WEB_MERCHANT_SECRET for web, PAYHERE_MERCHANT_SECRET for native and an approved public HTTPS origin in PUBLIC_BASE_URL. Never expose the secrets to a client. POST /api/cafe/payhere/notify must reach the backend over HTTPS. Use a PayHere-enabled native build. Expo Go cannot load the native SDK.

Use a test customer with contact details and test Wallet funds. On web and mobile choose an available item, quantity and future pickup. Review the final price, confirm, and compare the receipt and My orders with Staff Live Orders. Check wallet debit and raw material movement once. Repeat with an insufficient balance, cancellation, network loss, sandbox decline and delayed notification. Verify the cart survives an unsuccessful attempt. Reject a paid order and confirm the Wallet credit, receipt and inventory adjustment. Complete a separate paid order and verify tracking updates. No-recipe products use the menu availability flag only.

If a callback never arrives, keep the attempt pending. Investigate the merchant reference and callback delivery with the gateway owner. Contradictory terminal responses and chargebacks need manual review. Do not infer payment from a browser return. Cart and checkout keys are in memory and do not survive full process loss. Inspect My orders before starting another checkout.

## Change inventory

- Modified `backend/src/config/localCustomerApi.js`
- Modified `backend/src/modules/cafe/controllers/cafeOrderController.js`
- Modified `backend/src/modules/cafe/repositories/cafeOrderRepository.js`
- Modified `backend/src/modules/cafe/repositories/cafeReportRepository.js`
- Modified `backend/src/modules/cafe/routes/cafeRoutes.js`
- Modified `backend/src/modules/cafe/services/cafeOrderService.js`
- Modified `backend/src/modules/cafe/services/cafeReportService.js`
- Modified `backend/src/modules/cafe/validators/cafeOrderValidators.js`
- Modified `backend/src/modules/payments/services/payhereService.js`
- Modified `backend/src/shared/db/bookingPools.js`
- Modified `customer-mobile/src/models/cafeOrder.js`
- Modified `customer-mobile/src/services/cafeOrderApi.cjs`
- Modified `customer-mobile/src/viewmodels/useCafeReviewPaymentViewModel.js`
- Modified `customer-mobile/src/views/components/CafePaymentMethodModal.js`
- Modified `customer-mobile/src/views/screens/CafeOrderSuccessScreen.js`
- Modified `customer-mobile/src/views/screens/CafeOrderTrackingScreen.js`
- Modified `customer-mobile/src/views/screens/CafeOrdersScreen.js`
- Modified `customer-mobile/src/views/screens/CafeReviewPaymentScreen.js`
- Modified `web-app/src/admin/features/reports/services/reportCsv.js`
- Modified `web-app/src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js`
- Modified `web-app/src/customer/features/cafe-storefront/views/components/OrderListCard.jsx`
- Modified `web-app/src/customer/features/cafe-storefront/views/components/PaymentMethodDialog.jsx`
- Modified `web-app/src/customer/features/cafe-storefront/views/pages/CafeOrderSuccessPage.jsx`
- Modified `web-app/src/customer/features/cafe-storefront/views/pages/CafeOrderTrackingPage.jsx`
- Modified `web-app/src/customer/features/cafe-storefront/views/pages/CafeReviewPaymentPage.jsx`
- Modified `web-app/src/shared/components/cafe/OrderDetailsPanel.jsx`
- Modified `web-app/src/shared/components/cafe/OrdersTable.jsx`
- Modified `web-app/src/shared/models/cafe/cafeOrder.js`
- Modified `web-app/src/shared/services/cafe/cafeOrderApi.js`
- Modified `web-app/src/staff/features/order-management/viewmodels/useOrderHistoryViewModel.js`
- Modified `web-app/src/staff/features/order-management/views/components/OrderCard.jsx`
- Modified `web-app/src/staff/features/order-management/views/pages/StaffOrderHistoryPage.jsx`
- New `backend/database/checks/cafe-payment-owner-review.sql`
- New `backend/docs/cafe-payment-checkout.md`
- New `backend/migrations/20261227_cafe_payments.sql`
- New `backend/src/modules/cafe/repositories/cafePaymentRepository.js`
- New `backend/src/modules/cafe/repositories/cafePool.js`
- New `backend/src/modules/cafe/repositories/cafePromotion.js`
- New `backend/tests/cafePayhere.test.js`
- New `backend/tests/cafePayment.postgres.test.js`
- New `backend/tests/fixtures/cafeNeonBaseline.sql`
- New `web-app/src/customer/features/cafe-storefront/services/cafePayhere.js`
- New `web-app/tests/cafeCheckout.browser.mjs`
- New `web-app/tests/cafeCheckoutFlow.test.js`
- New `backend/database/cafe/01-prerequisites.sql`
- New `backend/database/cafe/02-roles.sql`
- New `backend/database/cafe/04-permissions.sql`
- New `backend/database/cafe/05-verify.sql`
- New `backend/database/cafe/06-rollback-before-grants.sql`
- Modified `backend/scripts/register-usb-development.ps1`
- Modified `backend/scripts/start-usb-development.ps1`
- Modified `backend/tests/bookingPayhere.test.js`
- Modified `backend/tests/walletPayhere.test.js`
