# Admin Booking Details (Phase 03C)

## Endpoint

`GET /api/admin/bookings/:bookingId` accepts a UUID and requires the Admin authorization middleware supplied through `createAdminBookingRouter({ requireAdminAuth })`. The app leaves this router unmounted. In a composition where the router is mounted, the guard runs before validation. Responses use `Cache-Control: no-store`.

| Status | Response |
| --- | --- |
| 200 | `{ "success": true, "message": "Booking details retrieved successfully.", "data": ... }` |
| 400 | Invalid UUID. The validation envelope includes the `bookingId` field error. |
| 404 | Missing or soft-deleted booking, with the same generic message for either case. |
| 500 | Generic booking details error. Internal SQL and connection information stay private. |
| 503 | Router composed without a callable Admin guard. The actual guard owns its authentication and authorization denial responses. |

Register future named routes `/calendar`, `/export/preview`, and `/export.csv` before `/:bookingId`, as Phase 03B already does for `/summary`. Keep the router unmounted until the production Admin guard is reviewed and approved.

## Response fields

| Object | Fields and semantics |
| --- | --- |
| Booking | `id`, `podId`, `podName`, nullable `podLocation`, `bookingType`, `status`, `paymentStatus`, `createdAt`, `sessionStart`, `sessionEnd`, `durationMinutes`, `totalAmount`, `currency`, nullable `participantCount`, nullable `holdExpiresAt`, `holdActive`, and `asOf`. The clock is PostgreSQL's statement timestamp. An elapsed hold does not change stored status. |
| `customer` | `customerProfileId`, `name`, `email`, and `role` (`CUSTOMER` or `ORGANIZER`). Names and email addresses are current account values. The booking schema has no historical identity snapshots. |
| `groupWorkflow` | Null when unavailable. Otherwise `phase`, `protocolVersion`, `roundNumber`, `invitationExpiresAt`, `confirmationExpiresAt`, and nullable `readyAt`, read from the workflow row. |
| `participants[]` | `id` (participant row UUID), `customerProfileId`, `name`, `role` (`ORGANIZER` or `MEMBER`), `participationStatus`, `removedReason`, `includedInParticipantCount`, `recordedShareAmount`, `agreedAmount`, `collectedAmount`, `paymentStatus`, `paidAt`, `acceptedAt`, `rejectedAt`, and `refundedAmount`. Solo uses an empty array. A Group without a preserved roster can also have an empty array and a null count. |
| `payment` | `originalAmount`, `method`, `collectedAmount`, `settledAt`, persisted booking payment `status`, `evidenceStatus` (`VERIFIED`, `UNVERIFIED`, or `NO_SUCCESS_RECORDED`), `hasUnattributedPayHereSuccess`, and verified `records[]` containing `id`, `payerCustomerProfileId`, `method`, `amount`, and `paidAt`. The settlement timestamp is the latest recorded payment timestamp among the verified funding rows. |
| `cancellation` | `cancelled`, nullable `cancelledAt`, nullable `reason`, and `type` (`PAID`, `UNPAID`, `UNKNOWN`, or null when the booking is outside the Cancelled state). The timestamp and reason come from persisted fields. Paid refers to the persisted booking payment status, with evidence reported separately. |
| `refund` | `evidenceStatus` (`VERIFIED`, `PARTIALLY_VERIFIED`, `UNVERIFIED`, or `NOT_APPLICABLE`), nullable `processingStatus` (`CREDITED` only when all expected credits are verified), nullable `totalRefundedAmount`, nullable `destination`, and verified `records[]` containing `id`, `originalPaymentId`, `payerCustomerProfileId`, `amount`, `destination`, and `creditedAt`. |
| `accessPass` | `exists`, nullable `persistedStatus`, `effectiveStatus` (`NOT_ISSUED`, `SCHEDULED`, `ACTIVE`, `EXPIRED`, `REVOKED`, or null if unknown), and nullable `validFrom` and `validUntil`. Revocation takes precedence over time. An active pass is scheduled before its start, active within its half-open validity window, and expired at its end. This reports metadata and grants no door access. |

Timestamps are UTC ISO 8601 strings with PostgreSQL fractional precision. LKR amounts are exact decimal strings. Null marks unavailable or inapplicable evidence. The query selects explicit safe fields and uses no customer-facing pass mapper.

## Evidence rules

- **Roster.** The roster includes preserved declined, expired, and removed members. The count shares Phase 03B's rule. It includes eligible Accepted and Paid members and includes Pending invitations only while a Pending hold is live. Cancelled, Expired, and elapsed-hold groups retain the recorded eligible Accepted or Paid members as historical count evidence. A missing eligible organizer or a paid roster with fewer than two eligible members makes the count unknown. `recordedShareAmount` is the stored split. `agreedAmount` requires a finalized Paid split or a matching current-round authorization for an eligible Accepted member. `acceptedAt` uses the stored timestamp. The rejection event identifies its recipient as its subject in the current writer, so it cannot reliably timestamp the rejecting member. `rejectedAt` is null.
- **Payments.** Phase 03B and Phase 03C share settlement rules. Wallet charges require a matching original booking deduction, exact total, and matching group payer roster where applicable. A PayHere success qualifies only with compatible persisted booking and payment states, full organizer funding, a gateway reference used internally, and payment timestamp matching pass issuance. The inspected successful callback writes `paid_at = NOW()` and creates the pass with a `now()` default in the same transaction. Late-success paths record payment success without issuing a pass. Older missing, conflicting, or recreated pass evidence can leave funding unverified. Unattributed successes are reported separately and contribute no collected amount. The API omits gateway references and provider payloads. A historical organizer-funded PayHere group can have verified funding from one payer without attributing contributions to other members.
- **Refunds.** A refund record must match a verified original payer and amount and a persisted matching Wallet credit, including booking, owner, description, currency and destination. Conflicting duplicate payment or credit references are excluded. Verified partial evidence can be shown without asserting complete credit processing. Original payment status and collections remain independent from refunded totals. The API does not use `updated_at` as cancellation evidence.
- **Snapshot.** A single parameterized PostgreSQL SELECT reads booking, roster, settlement, refunds and pass metadata in one statement snapshot. It aggregates payments and refund evidence separately before projecting participants or totals. The repository performs no writes and takes no write locks.

## Illustrative successful responses

Both examples are `data` objects inside the documented success envelope. Identifiers are symbolic.

### Individual booking

```json
{
  "id": "<booking UUID>",
  "podId": "<pod UUID>",
  "podName": "Example Pod",
  "podLocation": "Colombo",
  "bookingType": "SOLO",
  "status": "CONFIRMED",
  "paymentStatus": "COMPLETED",
  "createdAt": "2026-12-12T04:00:00.123456Z",
  "sessionStart": "2026-12-13T03:00:00.000000Z",
  "sessionEnd": "2026-12-13T04:00:00.000000Z",
  "durationMinutes": 60,
  "totalAmount": "2400.00",
  "currency": "LKR",
  "participantCount": 1,
  "holdExpiresAt": null,
  "holdActive": false,
  "asOf": "2026-12-12T04:20:00.000000Z",
  "customer": { "customerProfileId": "<owner UUID>", "name": "Example Customer", "email": "customer@example.invalid", "role": "CUSTOMER" },
  "groupWorkflow": null,
  "participants": [],
  "payment": {
    "originalAmount": "2400.00", "method": "WALLET", "collectedAmount": "2400.00",
    "settledAt": "2026-12-12T04:01:00.000000Z", "status": "COMPLETED",
    "evidenceStatus": "VERIFIED", "hasUnattributedPayHereSuccess": false,
    "records": [{ "id": "<payment UUID>", "payerCustomerProfileId": "<owner UUID>", "method": "WALLET", "amount": "2400.00", "paidAt": "2026-12-12T04:01:00.000000Z" }]
  },
  "cancellation": { "cancelled": false, "cancelledAt": null, "reason": null, "type": null },
  "refund": { "evidenceStatus": "NOT_APPLICABLE", "processingStatus": null, "totalRefundedAmount": null, "destination": null, "records": [] },
  "accessPass": { "exists": true, "persistedStatus": "ACTIVE", "effectiveStatus": "SCHEDULED", "validFrom": "2026-12-13T03:00:00.000000Z", "validUntil": "2026-12-13T04:00:00.000000Z" }
}
```

### Group booking

This Pending Group has a recorded split but has collected no verified payment.

```json
{
  "id": "<booking UUID>",
  "podId": "<pod UUID>",
  "podName": "Example Pod",
  "podLocation": "Colombo",
  "bookingType": "SHARED",
  "status": "PENDING",
  "paymentStatus": "PENDING",
  "createdAt": "2026-12-12T04:00:00.123456Z",
  "sessionStart": "2026-12-13T03:00:00.000000Z",
  "sessionEnd": "2026-12-13T04:00:00.000000Z",
  "durationMinutes": 60,
  "totalAmount": "2400.00",
  "currency": "LKR",
  "participantCount": 2,
  "holdExpiresAt": "2026-12-12T04:05:00.000000Z",
  "holdActive": true,
  "asOf": "2026-12-12T04:02:00.000000Z",
  "customer": { "customerProfileId": "<organizer UUID>", "name": "Example Organizer", "email": "organizer@example.invalid", "role": "ORGANIZER" },
  "groupWorkflow": {
    "phase": "INVITING", "protocolVersion": 2, "roundNumber": 1,
    "invitationExpiresAt": "2026-12-12T04:05:00.000000Z", "confirmationExpiresAt": "2026-12-12T04:05:00.000000Z", "readyAt": null
  },
  "participants": [
    { "id": "<participant UUID>", "customerProfileId": "<organizer UUID>", "name": "Example Organizer", "role": "ORGANIZER", "participationStatus": "ACCEPTED", "removedReason": null, "includedInParticipantCount": true, "recordedShareAmount": "1200.00", "agreedAmount": "1200.00", "collectedAmount": null, "paymentStatus": null, "paidAt": null, "acceptedAt": null, "rejectedAt": null, "refundedAmount": null },
    { "id": "<participant UUID>", "customerProfileId": "<member UUID>", "name": "Example Member", "role": "MEMBER", "participationStatus": "PENDING", "removedReason": null, "includedInParticipantCount": true, "recordedShareAmount": "1200.00", "agreedAmount": null, "collectedAmount": null, "paymentStatus": null, "paidAt": null, "acceptedAt": null, "rejectedAt": null, "refundedAmount": null }
  ],
  "payment": { "originalAmount": "2400.00", "method": null, "collectedAmount": null, "settledAt": null, "status": "PENDING", "evidenceStatus": "NO_SUCCESS_RECORDED", "hasUnattributedPayHereSuccess": false, "records": [] },
  "cancellation": { "cancelled": false, "cancelledAt": null, "reason": null, "type": null },
  "refund": { "evidenceStatus": "NOT_APPLICABLE", "processingStatus": null, "totalRefundedAmount": null, "destination": null, "records": [] },
  "accessPass": { "exists": false, "persistedStatus": null, "effectiveStatus": "NOT_ISSUED", "validFrom": null, "validUntil": null }
}
```
