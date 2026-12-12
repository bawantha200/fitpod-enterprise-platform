# Admin Booking Calendar and Availability (Phase 03D)

## Request

`GET /api/admin/bookings/calendar?podId=<uuid>&date=2030-05-13&view=day`

- `podId` and `date` are required. Supply a real Asia/Colombo calendar date as `YYYY-MM-DD`, in years `0100`–`9999` inclusive. Malformed dates, nonexistent dates, and years outside that range receive `400` with a `date` field error.
- `view` is `day` (default) or `week`. Week starts Monday and ends Sunday, including across month and year boundaries. `startDate` and `endDate` are inclusive local dates.
- The entire selected range and the local midnight immediately after its last day must fit within the supported years. `0100-01-01` is valid in Day view, while its week starts in `0099` and returns `400`. The last valid Day request is `9999-12-30` and the last complete Week runs from `9999-12-20` through `9999-12-26`. `9999-12-31` in Day view and the week beginning `9999-12-27` return `400` because the required following midnight falls outside the supported years.
- The lower bound prevents the shared customer time converter from treating years `0000`–`0099` as `1900`–`1999`. The following-midnight check keeps the query and `24:00` schedule boundaries within the supported local range. UTC timestamps can begin on the previous UTC date when that instant is inside the requested Colombo day.
- The route uses the shared Admin authorization dependency and `Cache-Control: no-store`. The router remains unmounted in the normal Express app. Register `/calendar` before `/:bookingId`.
- Invalid input returns `400`, and an unknown or soft-deleted pod returns `404`. Missing or non-Colombo booking settings produce `503`. Unexpected availability or database errors use a generic `500` response. A router composed without an Admin guard fails closed with `503`.

## Response contract

A success uses `{ "success": true, "message": "Booking calendar retrieved successfully.", "data": ... }`.

| Field | Meaning |
| --- | --- |
| `pod` | `id`, `name`, nullable `location`, persisted `status`, and nullable `capacity`. |
| `view`, `date`, `startDate`, `endDate` | Selected view, requested date, and inclusive range boundaries. |
| `timezone`, `asOf` | `Asia/Colombo` and the authoritative database statement timestamp in UTC. |
| `settings` | `availabilityIntervalMinutes`, `changeoverDurationMinutes`, `holdDurationMinutes`, and `groupBookingExpiryMinutes` from the database. Individual deadlines come from the booking row. |
| `durations[]` | Active `id`, `durationMinutes`, `displayLabel`, and `sortOrder`. |
| `days[]` | One or seven days using the fields below. Empty arrays represent empty sections. |

| Day field | Meaning |
| --- | --- |
| `date` | Local calendar date. |
| `operatingHours[]` | Effective `openTime` and `closeTime` as local clock strings. An empty array represents a closed day. |
| `scheduleException` | Null or an exception with `id`, `isClosed`, nullable `openTime` and `closeTime`, and nullable `reason`. |
| `operationallyAvailable` | Whether the pod's current persisted state is `AVAILABLE`. This is independent of the effective operating hours on the day. |
| `events[]` | `id`, `bookingType`, `status`, `paymentStatus`, original UTC `sessionStart` and `sessionEnd`, `customerName`, nullable `participantCount` and `holdExpiresAt`, `effectiveState`, and `blocksAvailability`. Cross-midnight sessions can appear on multiple days with the same ID and original timestamps. |
| `cleaningWindows[]` | Configured cleaning `id`, nullable `description`, UTC `startTime` and `endTime`, including sources outside operating hours. |
| `changeoverBuffers[]` | Engine-relevant `bookingId`, UTC `startTime`, and `endTime`, clipped to the date. A carry-in can have a buffer on a day with no corresponding booking event. |
| `unavailableIntervals[]` | UTC `startTime` and `endTime` for the non-overlapping union of scheduled cleaning and engine-blocking occupancy/changeover within effective hours. This display union does not enumerate every reason a slot could be unavailable. |
| `availableSlots[]` | One group per active duration. Each group contains `durationId`, `durationMinutes`, and `slots[]` with `durationId`, `durationMinutes`, and UTC `startTime` and `endTime`. Unavailable pods and closed days yield empty slot arrays. |

Pricing is evaluated within the existing customer engine and omitted from the calendar response. Calendar customer identity is limited to display name. The participant count shares the Summary and Reservations module's roster rules.

## Scheduling and availability behavior

- **Shared engine.** The change to the customer Booking service exports the existing snapshot evaluator, effective-hours and blocking helpers, and time conversions. No calculation, transaction, endpoint route, or validation rule changed. The Admin service evaluates each duration using the same snapshot evaluator as customer availability and passes one database clock to every calculation.
- **Hours and exceptions.** Active weekday rows supply normal hours. A dated closure overrides them with no opening ranges. An exception containing opening and closing times replaces normal hours for that date. No mock schedule values are used.
- **Reservation state.** Confirmed and completed sessions are displayed from stored timestamps. They block only under the customer engine's completed-payment and session-end-plus-changeover predicate. Pending rows with a future hold deadline are `ACTIVE_HOLD`, including inconsistent payment states where the customer engine still blocks a live hold. Missing deadlines yield `PENDING_WITHOUT_HOLD`; elapsed deadlines yield `ELAPSED_HOLD`. Both are non-blocking. Cancelled, expired and soft-deleted rows are excluded from the calendar. Status fields remain persisted values.
- **Cleaning and buffers.** Scheduled cleaning and reservation changeover are separate. A live hold blocks the held session and its configured post-session changeover under the existing engine. A completed session can still block during a live changeover. The display preserves source windows and merges intersections with effective hours so overlapping sources are counted once. The slot engine requires aligned future starts, full duration and changeover within one operating range, and excludes cleaning and occupancy overlap.
- **Pod status.** The schema currently supports `AVAILABLE`, `OCCUPIED`, and `MAINTENANCE`. The API reports the current state for the selected pod and returns no slots when it is unavailable, while retaining reservation history and configured exceptions. The schema exposes no timed maintenance history. Date exceptions express dated closures; they have no separate maintenance classification. Capacity is informational in the calendar.
- **Snapshot and bounds.** One parameterized SQL statement returns the selected pod, configuration and overlapping bookings for one day or seven days. It includes eligible carry-in changeovers and preserves the customer query's per-day lookback for slot parity. Active duration rows, operating hours, cleaning, exceptions and pricing rules are retrieved once per request. There are no per-slot database reads, row locks, or lifecycle writes. A week still evaluates the engine for each active duration and each day. Query plans and latency on production volumes remain unverified.

Availability is advisory. Booking creation continues to revalidate availability using its existing transactional workflow.

## Illustrative day response

This example shows the `data` object for an inactive slot schedule on a dated closure.

```json
{
  "pod": { "id": "<pod UUID>", "name": "Example pod", "location": "Colombo", "status": "AVAILABLE", "capacity": 4 },
  "view": "day",
  "date": "2030-05-13",
  "startDate": "2030-05-13",
  "endDate": "2030-05-13",
  "timezone": "Asia/Colombo",
  "asOf": "2030-05-12T22:30:00.000000Z",
  "settings": {
    "availabilityIntervalMinutes": 15, "changeoverDurationMinutes": 15,
    "holdDurationMinutes": 5, "groupBookingExpiryMinutes": 10
  },
  "durations": [{ "id": "<duration UUID>", "durationMinutes": 60, "displayLabel": "60 minutes", "sortOrder": 1 }],
  "days": [{
    "date": "2030-05-13",
    "operatingHours": [],
    "scheduleException": { "id": "<exception UUID>", "isClosed": true, "openTime": null, "closeTime": null, "reason": "Holiday" },
    "operationallyAvailable": true,
    "events": [],
    "cleaningWindows": [],
    "changeoverBuffers": [],
    "unavailableIntervals": [],
    "availableSlots": [{ "durationId": "<duration UUID>", "durationMinutes": 60, "slots": [] }]
  }]
}
```

## Illustrative week response

For `date=2031-01-01&view=week`, the range crosses a year boundary. Each daily object has the fields above.

```json
{
  "view": "week",
  "date": "2031-01-01",
  "startDate": "2030-12-30",
  "endDate": "2031-01-05",
  "timezone": "Asia/Colombo",
  "days": [
    { "date": "2030-12-30" }, { "date": "2030-12-31" }, { "date": "2031-01-01" },
    { "date": "2031-01-02" }, { "date": "2031-01-03" }, { "date": "2031-01-04" },
    { "date": "2031-01-05" }
  ]
}
```
