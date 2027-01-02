# Gym Dashboard

The Admin Gym Dashboard brings booking trends, lifecycle counts, today’s pod schedule, maintenance issues and recent bookings into the existing portal shell. The previous dashboard exposed a booking summary. The existing Booking Management screens remain the place to inspect and act on individual records.

## Metrics and data sources

| Section | Definition and source |
| --- | --- |
| Total Bookings | Undeleted booking rows with scheduled start in the selected inclusive range of Asia/Colombo dates. Every persisted lifecycle status counts once. |
| Completed Sessions | The subset of that same cohort with persisted `COMPLETED` status. The cohort uses scheduled start, so completion date does not move a booking between periods. |
| Booking trend | Daily counts, grouped in seven-day buckets for ranges longer than 35 days. The comparison uses the immediately preceding period of equal length. When the comparison count is zero, the dashboard omits percentage change. |
| Booking status | Confirmed, Completed, Pending, Cancelled and Expired map directly to the corresponding stored statuses. Confirmed describes the booking lifecycle and can include an elapsed session. |
| Booking Revenue | Unavailable. Existing reporting verifies settlement and refunds per booking. A period-wide total needs an authoritative, reconciled booking ledger that links historical collections to refunds and reversals, accounts for retained charges and participant contributions, and excludes wallet top-ups and Café payments. |
| Pod Utilization | Unavailable. A valid historical ratio needs the union of qualifying booked minutes divided by historical bookable capacity in pod-minutes, with elapsed time, closures, maintenance and buffers applied consistently. Historical pod operational state and availability coverage still need verification. |
| Today’s pod operations | Existing Admin pod list and day calendar. Effective opening hours, reservations, holds, completed sessions, cleaning, changeover and bookable slots are projected by the calendar service. The timeline’s marker uses the calendar snapshot time. |
| Needs attention | Pods whose current management status is Maintenance. Up to four display, with a count of additional pods. |
| Recent bookings | The six most recently created bookings by `created_at DESC, id DESC` within the selected scheduled-start cohort and optional status filter. The table projects reference, customer name, pod, start and status. |

## Read contracts and authorization

Both new read-only endpoints use the existing Admin booking guard, `admin.bookings.read`, and `Cache-Control: no-store`. Supply inclusive `from` and `to` ISO dates for up to 90 days. Unknown query fields and invalid dates receive HTTP 400.

- `GET /api/admin/bookings/dashboard` returns `{ asOf, from, to, previousFrom, previousTo, series, statuses }` inside the existing success envelope. Each zero-filled series entry contains `day`, `previousDay`, `current`, `previous`, `completed` and `previousCompleted`. The status dictionary contains observed statuses for the selected period.
- `GET /api/admin/bookings/dashboard/recent` accepts an optional canonical booking `status` and returns up to six rows with `id`, `customerName`, `podName`, `status` and `sessionStart`.
- `GET /api/admin/pods` and `GET /api/admin/bookings/calendar?view=day&podId=…&date=…` retain their current permission checks. Schedule retrieval requires access to pod selection and booking reads.

Super Admin and System Admin follow existing effective grants. Full-access Admins with booking reads can use the business dashboard. Limited System Admins retain their Operations Dashboard. The revenue placeholder requires `admin.payments.read`. The new endpoints return no financial fields. Staff and Customer sessions cannot access the booking endpoints.

SQL uses bound Colombo midnight boundaries on `bookings.start_time` and groups booking rows before filling the date series. The recent query limits rows before joining customer and pod lookups. Both queries use columns already read by the Admin reporting repository. The checked-in implementation adds no schema, indexes or privileges. Local query timings on a small fixture do not establish the production plan, index coverage or performance.

Each section loads independently. The default reporting period is 30 days. Changing dates cancels obsolete analytics and recent requests. Refresh retries current resources and retains the last successful snapshot for the same parameters when a retry fails. Dashboard responses remain in the mounted session’s memory. The schedule is scoped to today and changes date at Colombo midnight. Dashboard loads issue no device operations or physical-state reads.

## Local qualification

- Focused frontend tests passed 43 of 43. Booking reporting, calendar, export and route authorization tests passed 39 of 39.
- Disposable PostgreSQL passed 23 of 25 test entries, including the dashboard calculations, API authorization, request validation and 90-day rollup. One existing reservation fixture expects a projection without `paymentOutcomes` and fails along with its parent suite. The broader frontend run also found an existing Booking Management test whose expected payment status map omits Cancelled.
- The integrated Chromium check rendered real dashboard responses from the Admin API backed by disposable PostgreSQL. Portal sign-in and operational widgets used browser fixtures in that check.
- Mocked Chromium coverage included all nine requested widths from 320px through 1920px, a 720px reflow equivalent to 200% zoom on a 1440px desktop, Light and Dark appearances, reduced motion, both desktop sidebar states and the mobile drawer. It also exercised keyboard chart focus, date and status controls, the Booking Management link, and loading, stale, empty and retry states. The default System Admin fixture stayed on Gym operations without querying the business dashboard. A System Admin fixture with explicit business access rendered booking data with financial UI hidden.
- The seeded local dashboard request took 6.7 ms end to end. PostgreSQL reported 0.148 ms of execution on the small fixture and 17.69 ms for a 90-day request covering 10,000 seeded bookings. Production query plans and network timings were outside this qualification.
- A local build comparison substituted the Git HEAD dashboard while keeping other workspace sources constant. The new dashboard added 4,700 gzip bytes to the entry JavaScript and 836 gzip bytes to the main stylesheet. The production build still warns about large chunks.

Revenue and utilization remain release gates for the full dashboard brief. No production schema, indexes or grant changes were applied or established as necessary for the implemented queries. Any proposed financial or historical availability changes need a verified source and explicit approval before database work.
