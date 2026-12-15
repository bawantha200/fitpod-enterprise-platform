# Paid Booking Cancellation and Wallet Refund

Customers can cancel a fully paid, confirmed booking within 60 minutes of confirmation. The window starts when the access pass is issued, which is the server-recorded confirmation time, and the session start time does not shorten it. A successful cancellation revokes the access pass and credits 100% of each original payment to that payer's FitPod Wallet. PayHere/card payments are credited to FitPod Wallet; this flow does not request a refund to the card.

For Group bookings, only the organizer can cancel, and cancellation ends the whole booking. Every customer who paid receives their own original amount. Booking details show only the signed-in customer's refund receipt.

## Customer flow in the app

1. Open **Bookings**, select a paid booking, then open **Booking Details**.
2. While the cancellation countdown is active, choose **Cancel Booking**. Review the booking, your refund amount, and the FitPod Wallet destination.
3. Choose **Confirm Cancellation**. The server cancels the booking, revokes its access pass, and records the wallet credit in one database transaction.
4. Booking Details shows the credited amount, time, destination, and refund reference. **Open Wallet** or **Transaction history** to see the credit.

The confirmation screen states that the access pass stops working after cancellation. Group organizers are told that the full Group booking is cancelled and each payer receives their own amount.

## API

`POST /api/bookings/:bookingId/cancel-paid` requires customer authentication and takes no request body. A successful response includes a caller-scoped receipt:

```json
{
  "booking_id": "booking UUID",
  "status": "CANCELLED",
  "payment_status": "COMPLETED",
  "already_cancelled": false,
  "refund_processing": "CREDITED",
  "refund": {
    "id": "refund UUID",
    "wallet_transaction_id": "wallet transaction UUID",
    "amount": "1250.01",
    "currency": "LKR",
    "destination": "FITPOD_WALLET",
    "credited_at": "2026-12-06T08:00:00.000Z"
  }
}
```

`GET /api/bookings/:bookingId` returns `paid_cancellation` for an eligible organizer and `paid_refund` only for a customer with a persisted refund. Refund details never include another Group member's amount or reference.

## Database and safety

Apply `backend/migrations/20261210_paid_booking_refunds.sql` and `backend/migrations/20261211_allow_wallet_refund_credits.sql` before enabling the feature. The first migration creates a unique refund record for each original payment; the second allows the `CREDIT` transaction type in the wallet ledger. Wallet balance, ledger entry, refund receipt, booking cancellation, and pass revocation share one PostgreSQL transaction; a failure rolls all of them back. Retried requests return the persisted receipt without crediting again.

Original payment records and payer amounts are verified before cancellation. Wallet payments require a matching debit ledger entry. PayHere payments require the successful receipt and booking/pass confirmation evidence. Unresolved or ambiguous payments fail closed. Refund amounts use the exact original successful payment amounts in integer cents.

After both refund migrations are applied, the normal backend enables paid cancellation automatically. Startup checks that the refund table, its unique constraints, and the wallet `CREDIT` constraint exist before enabling the route. Set `PAID_BOOKING_CANCELLATION_ENABLED=false` to disable it; setting it to `true` while the migrations are missing makes startup fail closed.

This flow credits the FitPod Wallet and does not call PayHere to reverse a card charge. If gateway reversals, chargebacks, or administrative refunds are added, they must share the original-payment refund entitlement so a payment cannot be returned twice.

## Android walkthrough

1. Apply both refund migrations to the isolated test database. The backend enables the feature after confirming the schema is ready.
2. Start the backend and the customer app. Sign in, open **Bookings**, and choose a future paid booking.
3. Cancel before the countdown ends and confirm the displayed FitPod Wallet amount.
4. Check that the booking is `CANCELLED`, the pass is revoked, the payer's Wallet balance increased by the original payment amount, and transaction history contains one refund credit.
5. Repeat the request and confirm it returns the same refund reference without adding a second credit. For Group bookings, check each payer's own Wallet and receipt.
