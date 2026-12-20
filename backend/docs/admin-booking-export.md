# Admin Booking CSV Export (Phase 03E)

## Scope and requests

Phase 04B mounts both routes in the main Express app. They require an Admin access bearer through the injected `requireAdminAuth` guard and set `Cache-Control: no-store`. They are registered before `/:bookingId`. A composition without a callable guard fails closed with `503`. The CSV filename remains in `Content-Disposition`. Same-origin browser clients can read the header directly.

```http
GET /api/admin/bookings/export/preview?dateType=createdAt&from=2026-12-01&to=2026-12-12
GET /api/admin/bookings/export.csv?dateType=createdAt&from=2026-12-01&to=2026-12-12
```

All three parameters are required. `dateType` is `createdAt` (original booking creation) or `sessionStart` (original session start). `from` and `to` are explicit, real `YYYY-MM-DD` calendar dates. Both routes reject unknown fields, repeated values, reversed ranges and ranges over **366 inclusive calendar days** with the validation error envelope and `400`. Requests resolve preset labels to dates in the client.

The date predicates are shared with Reservations. They use midnight on `from` in Asia/Colombo as the inclusive lower bound and midnight after `to` as the exclusive upper bound. All non-deleted bookings in those bounds are eligible across all pods. Export does not use Reservations or Calendar state.

## Preview

Preview counts matching bookings without fetching the export rows or constructing a CSV. A valid request always returns the count, including zero and counts above the **10,000-row limit**. In those cases, `exportable` is false and `reason` explains why. The count is advisory until the separate download request.

```json
{
  "success": true,
  "message": "Booking export preview retrieved successfully.",
  "data": {
    "dateType": "createdAt",
    "from": "2026-12-01",
    "to": "2026-12-12",
    "timezone": "Asia/Colombo",
    "matchingCount": 42,
    "format": "CSV",
    "exportable": true,
    "maxRows": 10000,
    "asOf": "2026-12-12T07:30:00.123456Z",
    "reason": null
  }
}
```

## Download

Download recalculates the count independently. One PostgreSQL statement snapshot counts the matches, gates retrieval, and returns explicitly projected rows only for a count of **1 through 10,000**. The projection is also capped at 10,000. The service verifies that the received row count matches the database count before serializing. A zero or excessive count returns `422` in the existing JSON error envelope before CSV headers are set. Unexpected errors return a generic JSON `500` without internal database information. No successful file is truncated.

A successful response includes:

```http
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="fitpod-bookings-booked-date-2026-12-01-to-2026-12-12.csv"
Cache-Control: no-store
X-Content-Type-Options: nosniff
```

The other filename label is `session-date`. The filename comes from the validated dates and fixed type mapping. A future Axios integration can request a Blob. Reading `Content-Disposition` across origins requires the deployed CORS policy to expose that header, or the frontend can derive the documented filename locally. Global CORS is outside this phase.

## CSV format

The UTF-8 file starts with a BOM to aid Excel Unicode recognition. Fields are double-quoted, embedded quotes are doubled, and record separators are CRLF. Embedded commas, CR, LF, and Unicode characters are preserved. The fixed header follows the mock export order with `Pod name` added after `Customer name` and the mock-only `Data source` column omitted.

```csv
"Booking ID","Customer name","Pod name","Booked On (Asia/Colombo)","Session start (Asia/Colombo)","Session end (Asia/Colombo)","Booking type","Participant count","Total amount (LKR)","Booking status","Payment status","Payment method"
"b0000000-0000-4000-8000-000000000002","山田, ""නිමල්""","Example Pod","2026-12-12 08:00:00.123456","2026-12-13 09:00:00.000000","2026-12-13 10:00:00.000000","Group","2","2400.01","Confirmed","Paid","FitPod Wallet"
```

Rows sort by original creation timestamp descending, with UUID descending as a tie-breaker. Times are Colombo local `YYYY-MM-DD HH:mm:ss.ffffff` with the timezone in the column labels. Booking statuses and payment statuses are independent. Amounts retain the PostgreSQL decimal representation without currency symbols or grouping separators. Unknown participant counts and settlement methods use empty cells. Participant and verified Wallet or PayHere labels reuse the Reservations evidence rules. Attempts and refunds do not supply an original payment method.

Potential formula cells receive a leading apostrophe. Detection covers leading ASCII and full-width operators, leading tabs and line breaks, and whitespace, control and format characters that can conceal those prefixes. Numeric cells accept a validated numeric representation and receive no apostrophe. Spreadsheet importers can behave differently. Formula neutralization reduces risk alongside quoting and does not guarantee identical behavior across every application.

Only the listed fields reach the CSV. Customer emails, payment references, provider payloads, wallet references, and Access Pass material stay outside the response. The report is buffered in memory after validation. There are no persistent files, background jobs, temporary database writes, or streaming errors after CSV headers. The pool releases the connection when its single query succeeds or fails. A disconnected client may leave an in-flight query running until it completes.

The exact count can still scan a dense date range. Accepted exports also evaluate indexed participant and settlement evidence for each matching booking within the cap. Production-volume latency, memory under concurrency, and spreadsheet behavior outside the tested CSV representation remain unverified.
