# Customer Café cancellations

POST /api/cafe/orders/:orderId/cancel requires the customer session. Send reason,
paymentStatus, paymentReference (including null), paymentMethod and total from
the reviewed order. Only the reason is stored, with the authenticated user in
status history. The other fields detect stale previews. Refresh the order after
any uncertain response. Never retry automatically.

Only pending, nonlegacy preorders can be cancelled here. An open gateway attempt
must settle first. The earlier checkout-abandonment, late-notification and Staff
rejection paths retain their own policies. Paid Wallet cancellations use the
existing ledger. No migration is required for Wallet or unpaid cancellation.

## Card refunds (disabled by default)

The Booking refund table is booking-specific. A Wallet credit or an attempt
cancellation timestamp cannot represent a card refund. For a separately approved
sandbox deployment, the database owner reviews migrations/20261230_cafe_card_refunds.sql
after the Café baseline, on either side of the shared payment cutover. It adds
one row per original payment and restricted runtime access. Do not roll back
by removing rows with outstanding or completed refunds.

Use a dedicated sandbox database containing only synthetic sandbox payments.
Keep FITPOD_CAFE_DATABASE_URL protected. Configure PAYHERE_SANDBOX=true,
PAYHERE_APP_ID and PAYHERE_APP_SECRET on the backend and worker only. Obtain
the merchant's confirmation of Refund and Retrieval access and approved card
methods. Checkout secrets are separate. Enable FITPOD_CAFE_CARD_REFUNDS=sandbox
only after the queue is monitored and the worker is scheduled. No live mode.

The current production Neon branch is explicitly denied for sandbox refunds.
A separate Neon sandbox needs an owner-approved restricted pool target first.
Set FITPOD_CAFE_REFUND_SANDBOX_BRANCH to that sandbox branch ID in the API
and worker environments. This check cannot override the existing connection
pin. The disposable PostgreSQL fixture uses a loopback address without a
Neon branch. Do not point sandbox settings at production.

Schedule node scripts/reconcile-cafe-card-refund.cjs from backend with the
protected environment. The standalone worker does not load .env or DPAPI.
Inject the approved sandbox DATABASE_URL and FITPOD_CAFE_DATABASE_URL along
with the gateway and sandbox settings through the sandbox secret manager.
Each invocation handles at most one job. Pace according
to merchant rate limits. Do not schedule in production. Monitor failed jobs,
unprocessed requests, stale pending jobs and worker failures. The customer GET
reads persisted state only. Financial reporting must account separately for
processed original-method refunds, never as Wallet credits.

A committed cancellation queues REFUND_REQUESTED. A lookup lease expires
after one minute. A failed lookup before submission can be retried safely.
Only a matching RECEIVED payment can acquire the durable submission claim.
A durable claim becomes
REFUND_PENDING before any refund POST. PayHere REFUND REQUESTED stays pending,
REFUND PROCESSING maps to REFUND_PROCESSING and only a matched REFUNDED
retrieval maps to REFUND_PROCESSED. Explicit negative submission outcomes map
to REFUND_FAILED unless superseded by gateway evidence. After the claim, a crash or uncertain
submission can leave a pending record even if no POST was sent. Further runs only retrieve. Escalate to merchant support to reconcile
before any manual action. Never reset a claim or automatically retry a refund.

Gateway reference
- [Refund](https://support.payhere.lk/api-&-mobile-sdk/refund-api)
- [Retrieval](https://support.payhere.lk/api-&-mobile-sdk/retrieval-api)
