# Phase 04C Admin Booking frontend integration

Booking Management uses the Admin session client for summary, reservations, details, calendar, export preview, and CSV download. It cancels abandoned requests and discards results for superseded selections. Leaving the protected Admin route clears the booking UI. Reporting uses the access bearer and does not count as session activity.

The standard Admin-enabled `npm run dev` setup forwards Admin auth and reporting routes through Vite. The exact public `/api/pods` route provides calendar choices, including pods without reservations. The shared Customer and Café API settings remain unchanged. The same-origin proxy lets the browser read the CSV filename in `Content-Disposition`.

## Local fixture verification

From `web-app`, with the installed Chrome and PostgreSQL binary paths set for this machine:

```powershell
$env:FITPOD_LOCAL_ADMIN = 'false'
$env:FITPOD_ADMIN_BROWSER_MODE = 'browser-v1'
$env:FITPOD_VERIFY_BOOKING_UI = '1'
node tests/adminSession.browser.mjs
```

The browser fixture uses the real session flow and disposable PostgreSQL for Admin login. It runs the actual reporting router and validators with controlled report responses so loading, errors, and cancellation can be tested. The backend `adminBooking.postgres.test.js` suite separately exercises all six mounted routes with real queries against a disposable database. Neither command uses normal Neon.

## Phase 04D operator-confirmed results

The operator reported **15 of 15 manual checks passed** using the existing Admin account and the normal Neon database. This is the operator's live verification result. The automated fixture results above are separate evidence.

An intermittent HTTP `503` occurred earlier. It did not prevent completion of manual verification, and its root cause remains unconfirmed.

This functional result leaves the outstanding production security qualification requirements open, including the historical pre-fix evidence and the controlled Chrome authorization-race evidence. See the [Admin browser session security qualification](../../backend/docs/admin-browser-session-security-qualification.md).

## Manual verification checklist

1. Start the backend and web app with their standard `npm run dev` commands and the trusted local development certificate. Sign in at `https://localhost:5173/admin/login` and open Booking Management.
2. Confirm all six cards load. Search, change the date and status filters, sort a column, and use the next and previous buttons. Changing a filter should return to page 1. Open a booking to verify the details dialog and the display of missing data.
3. Select a pod and check both Day and Week. Confirm local hours, cleaning, unavailable intervals, and duration-specific available starts against the Colombo schedule.
4. Open Export Bookings. Verify the count, change the range, and confirm a download. The file should have the backend filename and include the selected date range independent of the reservation filters. Confirm that an empty or over-limit preview disables the download.
5. Check the reservation table and both dialogs on a narrow screen. Confirm sign-out removes the booking UI in open Admin tabs.
