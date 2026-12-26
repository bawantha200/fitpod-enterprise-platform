# Gym Booking Settings API (M02.6 Phase 03)

Base path `/api/admin/booking-rules`. The application mounts this router before the global 10 MB parser to enforce its own 32 KiB JSON limit. Existing Admin Bearer authorization, general IP limiter, CORS, HTTPS, revocation and persistent-session checks remain in effect. No cookie-only authentication or new permission. Responses use no-store. Use the existing Admin client. Do not display revision tokens as business settings.

The routes are registered even when migration tables are missing. Nothing reads the configuration at startup. Current production publication is disabled. No initialization, backfill, scheduling job or fallback configuration runs here.

## Reading

Success uses HTTP 200 and `{success:true,message,data}`. Reads include data.revision (current decimal string), serverNow (exact UTC), localDate (Colombo), timezone and publicationEnabled. Responses require a valid stored baseline. Calendar dates are YYYY-MM-DD. Page defaults to 1, limit to 20. Maximum page is 10000 and maximum limit is 50. Lists include page, limit, total and items.

| GET suffix | Parameters | Additional data |
|---|---|---|
| / | none | date, configuration and options for today |
| /effective | date required | schedule for that date and current request-time policies |
| /durations | optional date | items including inactive UUIDs, active minimumMinutes and maximumMinutes |
| /exceptions | optional date, page, limit | exception map entries visible in that schedule, sorted by date, with historical flags |
| /scheduled | page, limit | pending chain heads in activation order |
| /scheduled/:id | change UUID | current scheduled head |
| /history | page, limit | immutable events newest first |
| /history/:id | event UUID | one historical event |

Configuration contains the six scalar settings, hours, durations, cleaning and exceptions. Options pair supported values with their qualified subset. Only the latter may be proposed. Neither indicates live publication permission. The five-minute grid, three-minute solo hold and zero buffer are excluded from the qualified subsets. Historical events include id, change, previous, eventRevision, type, recordedAt, activatesAt, admin display name, changes and status. Baseline actor may be null. Use history for old events, not a past workout date.

## Commands

Send application/json. IDs are canonical lowercase UUIDs. Use one stable request id per operation and retain it across retries. expectedVersion is a positive decimal string. No administrator identity, role, timestamp, price or permission fields are accepted.

| Method and suffix | Body fields |
|---|---|
| POST /preview | type (PUBLISH, REPLACE or CANCEL), change, and corresponding command fields below |
| POST /publish | id, change (new chain UUID), expectedVersion, changes, optional effectiveDate |
| PATCH /scheduled/:id | id (new request UUID), expectedVersion, previous (current head event UUID), effectiveDate and full replacement changes |
| POST /scheduled/:id/cancel | id, expectedVersion, previous |

For replacements and cancellations the path supplies the change UUID. Preview instead supplies it in the body. A cancellation has no changes or effectiveDate. A replacement must still be future-dated. An immediate publication can include only soloHoldMinutes, groupSharedDeadlineMinutes, paidCancellationWindowMinutes and maxAdvanceBookingDays (null for unlimited). Scheduled publications use future Colombo midnight and may also contain availabilityIntervalMinutes, changeoverDurationMinutes and schedule collections.

Example preview (illustrative identifiers and revision)

```json
{
  "type": "PUBLISH",
  "id": "e6a228ee-950a-47a4-9c33-470f5bb790eb",
  "change": "e0a755c8-edbc-4164-ac5c-ca318cc2d2c3",
  "expectedVersion": "1",
  "effectiveDate": "2090-01-10",
  "changes": {
    "hours": {"1": [["04:00","12:00"],["13:00","22:00"]]},
    "changeoverDurationMinutes": 20
  }
}
```

Use hours keyed by weekday 0–6 (Sunday first), sorted non-overlapping periods or [] for closed. Use 24:00 only as an end. Durations and cleaning use stable UUID keys. Duration fields are minutes, active and order. Cleaning fields are weekday, period and active. Exceptions use ISO date keys with period (null for closure) and reason (up to 250 characters), or a null entry to remove an exception. At most 64 collection entries per command and 24 periods per weekday. The resolver validates merged records and dependent future states.

Preview returns advisory, revision, activation, publicationEnabled, conflictCount, conflicts (date, code and count only, first 50 groups), truncated, unresolvedCommitments and earliestSafeDate. Null means no automatic suggestion. A conflict is a successful impact calculation, HTTP 200. No customer identifiers, passcodes or payment references are returned. Preview uses a shared coordination lock and no persistence operations. Budget is 12 requests per authenticated user per minute and two in flight per router instance, in addition to the general limiter. Large histories still require performance qualification.

A future successful mutation returns version and replay. Publication rechecks the expected revision and protected commitments transactionally. Actor ID comes from req.user.userId and the name from the matching active staff user with the Admin role. The request cannot supply either. These success contracts are fixture-only during Phase 03.

## Errors

Authentication uses existing staff errors. Business errors use `{success:false,message,data:{code}}`.

| HTTP | Meaning |
|---|---|
| 400 | VALIDATION_FAILED, including unknown fields, bad types, dates or invalid intervals |
| 401 / 403 | Missing, expired, revoked or invalid credentials, or staff access denied |
| 404 | CHANGE_NOT_FOUND |
| 409 | STALE_REVISION, RETRY_MISMATCH, CHANGE_NOT_EDITABLE, COMPETING_CHANGE, LAST_ACTIVE_DURATION or BOOKING_CONFLICT with aggregate details |
| 413 / 415 | PAYLOAD_TOO_LARGE or JSON_REQUIRED |
| 422 | OPTION_NOT_QUALIFIED |
| 429 | PREVIEW_RATE_LIMITED or existing application rate limit |
| 503 | PUBLICATION_DISABLED for otherwise well-formed mutations. CONFIGURATION_NOT_READY for unavailable storage or baseline. Existing authentication availability failures remain separate. |

## Qualification and limits

From backend run `node --test tests/adminBookingRules.test.js`. With M02_LOCAL_PG=1 in the test process run `node --test tests/adminBookingRules.postgres.test.js` to create and destroy a private PostgreSQL 18 cluster. No application connection URL is accepted for mutation testing. Only an isolated test dependency graph substitutes the publication policy after verifying the cluster. The original app stays disabled. No real browser session, shared deployment or live operational writer integration is qualified by these tests.

Keep the Phase 01 and 02 transition gates. M03 review, access evidence, verified baseline, legacy group reconciliation, protected historical transition, operational writer coordination, calendar and website approvals, client compatibility, performance, high-risk options and explicit owner activation remain outstanding.
