# Admin Booking Summary and Reservations (Phase 03B)

Phase 04B mounts the six read-only reporting routes at `/api/admin/bookings` in the main Express application. The application injects its existing `requireAdminAuth` guard through `createAdminBookingRouter({ requireAdminAuth })`. Authorization runs before reporting validation or SQL. An isolated composition without a callable guard returns `503` without initializing reporting handlers. The router sets `Cache-Control: no-store`.

Send `Authorization: Bearer <Admin access JWT>` on each report request. In persistent browser mode, use the access JWT issued by the existing Admin session flow. The refresh cookie alone does not authorize reporting, and reporting requests do not extend inactivity. The guard applies the configured protocol, current staff eligibility and existing revocation rules. A missing or rejected bearer returns `401` when authorization is configured, and an authenticated staff principal without the required current role is denied. The existing error responses use `400` for report validation, `404` for a missing booking or pod, `422` for an export that cannot be produced, and a sanitized `500` for reporting failures.

Phase 04C connects Booking Management to these reports through the existing Admin session request client. The local Admin Vite proxy forwards `/api/admin/bookings/*` and the exact `/api/pods` catalog route in addition to Admin auth. The pods catalog supplies real IDs, including pods without reservations. The table delegates filters, sort, and pagination to the endpoint. Summary, details, calendar, and export preview have independent loading and retry states. Reporting failures are shown in the UI without a data fallback. See the [Admin Booking frontend verification guide](../../web-app/docs/admin-booking-frontend-integration.md).

## GET /api/admin/bookings/summary

`podId` is an optional pod UUID. Other reservation query fields have no effect on the summary. Counts include non-deleted bookings in the selected scope. Upcoming requires a `CONFIRMED` booking, `COMPLETED` payment, and a session start strictly after the statement's PostgreSQL timestamp. Completed, Pending, Cancelled and Expired use the persisted lifecycle. A Pending record with an elapsed hold remains Pending until the booking lifecycle reconciles it.

The summary categories do not necessarily form a complete partition of Total Bookings. For example, a paid confirmed booking that has started can be outside all five category counts until it is completed.

```json
{
  "success": true,
  "message": "Booking summary retrieved successfully.",
  "data": {
    "totalBookings": 8,
    "upcomingBookings": 2,
    "completedBookings": 2,
    "pendingBookings": 1,
    "cancelledBookings": 1,
    "expiredBookings": 1,
    "asOf": "2026-12-12T04:00:00.123456Z"
  }
}
```

## GET /api/admin/bookings

| Parameter | Accepted values |
| --- | --- |
| `podId` | Optional UUID. |
| `q` | Optional literal case-insensitive substring of the booking UUID, customer name, or email. Up to 200 characters after trimming. |
| `dateType` | `createdAt` (default) or `sessionStart`. |
| `from`, `to` | Optional calendar dates in `YYYY-MM-DD`. When both are supplied, `from` must be on or before `to`. Each date is inclusive in Asia/Colombo. |
| `status` | `PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`, `EXPIRED`. |
| `bookingType` | `SOLO`, `SHARED`. |
| `paymentStatus` | `PENDING`, `PARTIAL`, `COMPLETED`, `FAILED`. |
| `paymentMethod` | `WALLET`, `PAYHERE`. |
| `sort` | `createdAt` (default), `sessionStart`, `totalAmount`. |
| `direction` | `desc` (default) or `asc`. The UUID tie-breaker follows the same direction. |
| `page`, `pageSize` | One-based page (default 1). Page size is 10 (default), 25, or 50. |

All supplied filters are combined with AND. The UUID, name, and email search alternatives are combined with OR. The upper date bound is midnight after `to`, exclusive. The filtered total and page share one PostgreSQL statement snapshot. A page beyond the last row returns an empty `items` array and retains the filtered total. Invalid supported query parameters return `400` with field errors.

Example request `GET /api/admin/bookings?dateType=createdAt&from=2026-12-12&to=2026-12-12&bookingType=SHARED&page=1&pageSize=10`.

```json
{
  "success": true,
  "message": "Reservations retrieved successfully.",
  "data": {
    "items": [{
      "id": "b0000000-0000-4000-8000-000000000001",
      "customerName": "Example Customer",
      "customerEmail": "fixture@example.invalid",
      "podId": "a0000000-0000-4000-8000-000000000001",
      "podName": "Example Pod",
      "createdAt": "2026-12-11T18:30:00.123456Z",
      "sessionStart": "2026-12-13T03:00:00.000000Z",
      "sessionEnd": "2026-12-13T04:00:00.000000Z",
      "bookingType": "SHARED",
      "participantCount": 2,
      "totalAmount": "2400.00",
      "status": "CONFIRMED",
      "paymentStatus": "COMPLETED",
      "paymentMethod": "WALLET"
    }],
    "filteredTotal": 1,
    "page": 1,
    "pageSize": 10
  }
}
```

Booking amounts are decimal LKR strings. UTC timestamps preserve PostgreSQL's fractional precision. Names and email addresses are current owner profile fields. The list projects the requested fields explicitly.

## Participant and settlement evidence

- Solo bookings report one participant. A Group roster counts accepted or paid members and includes pending invitations while the booking has a live Pending hold. Declined, expired and explicitly removed members are excluded. Group counts are null when the eligible organizer is absent, or when a paid group has fewer than two eligible members.
- Completed payment status and a compatible lifecycle are required before identifying the original settlement method. Wallet evidence must reconcile to the booking total, include the organizer, and have exactly one matching deduction for each payment. Group Wallet evidence must also match the recorded paid roster. PayHere evidence requires a full organizer payment with a gateway reference and a payment timestamp matching Access Pass issuance. This supports historical organizer-funded group checkout and excludes unrelated late successes.
- Missing, conflicting or unsupported evidence yields null. PayHere attempts and Wallet credits do not qualify as the original payment method. Refunds are independent of the booking and payment statuses. The list does not select pass material or expose payment references.

The database resolves the exact filtered total before paging. Payment evidence is evaluated only for page rows unless payment method is a filter. Existing booking, participant, payment and ledger indexes support the joins. Deep offsets, broad search, and exact filtered totals can warrant query-plan review on representative data before rollout.

## Tests

Run `node --test tests/adminBooking.test.js` from `backend` with a dummy loopback `DATABASE_URL`, such as `postgresql://fixture:fixture@127.0.0.1:1/fixture`. The app test starts Express without running the backend scheduler and verifies that authorization rejects requests before any database access.

For real SQL and mounted HTTP coverage, set `FITPOD_ADMIN_BOOKING_PG_BIN` to the directory containing local PostgreSQL `initdb` and `pg_ctl` binaries and run `node --test tests/adminBooking.postgres.test.js`. The test creates and verifies a disposable loopback cluster before adding fixture data. It obtains a browser-v1 JWT through the existing Admin login route and exercises all six reports using the main application. It does not use a configured database URL or run migrations.
