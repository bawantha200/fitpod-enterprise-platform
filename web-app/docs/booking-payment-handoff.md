# Individual booking and Payment integration

Phase 04B implements the Booking side. The Payment and Receipt routes are proposed and await the Payment developer's agreement, registration and joint testing. Neither is registered by Booking. No payment success is implied by a redirect.

## Ownership

| Authenticated customer path | Owner | Status |
| --- | --- | --- |
| `/customer/booking/new` | Booking | Selection, availability, review and temporary hold |
| `/customer/bookings` and `/customer/bookings/:bookingId` | Booking | History, details, cancellation and access pass |
| `/customer/bookings/:bookingId/payment` | Payment | Proposed |
| `/customer/bookings/:bookingId/success` | Booking | Fetches and displays booking confirmation |
| `/customer/bookings/:bookingId/receipt` | Payment | Proposed |

Booking owns the handoff and the confirmation status display. Payment owns wallet balance, top-up, transaction history, PayHere, checkout, settlement, verification and receipts.

## Handoff and return

1. Booking posts an individual hold once, only after review. The handoff uses the ID returned in `data.booking.id` or recovered from the customer's own pending individual bookings. Navigation never posts another hold.
2. `paymentHandoff` in `src/customer/features/bookings/models/confirmation.js` supplies a React Router Link destination and optional history state. The path ID is the only required input. The allowlist contains bookingId, podId, startTime, endTime, expiresAt, serverNow, status, paymentStatus, returnTo and recoverTo. Times are server timestamps. No amount, user identity, access code or payment credentials are passed.
3. Treat all browser state as untrusted and disposable. Payment must fetch `GET /api/bookings/:bookingId` with customer authentication and independently validate ownership, current status, authoritative amount, expiry and payment eligibility with its own backend contracts. Resolve pending payment attempts before allowing a new attempt. Do not charge from a URL, history state, or availability quote.
4. Payment must verify settlement and refresh or invalidate its wallet balance and transaction history after any balance change. Then replace the checkout history entry with the fixed success route built from the validated booking ID. For cancellation or an unresolved return, recover via Booking Details. Rebuild local paths from the validated ID, never redirect to an arbitrary supplied URL.
5. Confirmation independently reads `GET /api/bookings/:bookingId`. It requires a matching owned SOLO booking with status CONFIRMED and payment_status COMPLETED. Pending or unpaid results allow a status recheck. No client-side settlement, automatic cancellation or pass issuance occurs. Home and history refetch on mount and resume. New Booking rechecks `GET /api/bookings/my` before allowing another reservation. Booking Details retrieves current access and cancellation eligibility.
6. Receipt navigation supplies the ID only. Payment must authenticate and authorize the receipt independently, including on direct access or refresh.

## Integration checklist

- Payment should export its routes from a Payment-owned feature. Coordinate a single registration under CustomerLayout with the customer router maintainer. Include the new paths in the customer viewport bootstrap in index.html at integration time. Do not register another success route.
- Once each destination is available, the Booking maintainer enables its individual flag in `destinations` and updates the unavailable-state assertions. Until then there is no active payment or receipt link.
- Jointly verify refresh, Back, denied ownership, expired holds, changed price, delayed confirmation, retry without duplicate charge, wallet refresh, receipt permissions and access-pass eligibility using isolated payment sandbox data. Current Booking tests do not validate payment processing.
