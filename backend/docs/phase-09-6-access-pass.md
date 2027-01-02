# Phase 09.6 customer access pass rehearsal

Run from the repository root in a fresh PowerShell window with dependencies already
installed in all three applications. Use PostgreSQL 18 binaries and synthetic data only.

```powershell
$env:FITPOD_STAFF_SESSION_PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_TEST_ACCESS_CLIENTS = 'true'
$env:NODE_ENV = 'test'
$env:DATABASE_URL = 'postgresql://127.0.0.1:1/isolated'
Set-Location backend
node --test tests/accessWorker.postgres.test.js
Set-Location ../customer-mobile
node --test tests/smartAccess.test.js
Set-Location ../web-app
npm run build
$env:FITPOD_CHROME_BINARY = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node tests/smartPass.browser.mjs
```

Check that no test skipped. The worker test creates a disposable cluster,
uses the synthetic baseline and restricted logins, and cleans it up on exit.
The scenario seeds a pending booking for a synthetic customer, settles with
the real Wallet repository, observes a queued intent, simulates a lost provider
response, checks that disclosure stays blocked and reconciles the installation.
Both client hooks use the same authenticated-handler contract in process with
synthetic request identities. No HTTP login, stored customer session or phone
is involved. The harness checks equality in memory without printing the digits.
The mock keypad accepts the code, relocks and rejects it after confirmed removal.
Cancellation uses the existing paid cancellation service within its deadline.
A separate short-lived booking verifies expiry independently of cancellation.
The group test checks one shared code and rejects a participant who is no longer paid.
The browser test serves the built Web route with mocked HTTP responses on loopback.
It checks seven widths, reveal, cancellation and logout without saving screenshots.

## Customer contract

All routes below use the existing customer authentication middleware, under
/api/bookings/:bookingId/access. Responses are private and no-store.

- GET /status returns demo, provider (MOCK or DEMO), bookingId, pod metadata,
  server now, booking and access boundaries in epoch milliseconds, state,
  credentialAvailable, retryAfterMs and simulated door timing. No digits.
- GET the base access path rechecks authorization and includes a string passcode
  only while ACTIVE. Never put this response in general booking state or storage.
- POST the base path remains exclusive to the legacy in-memory demonstration.
  The isolated provider accepts simulated keypad input from the fixture only.
- GET /history records legacy demo requests only. Shared codes do not identify
  the person at a keypad.

The fixture can use mocked HTTP transport. Neither client accepts a physical
provider classification. Production requires independent provider verification,
approved secure transport, database-owner review and a controlled rollout.
Never enable the fixture by changing shared database configuration.

## Physical Android follow-up

Use a dedicated signed development build and an approved isolated authenticated
API with a synthetic account. Do not point the shared app at a test authentication
bypass. No persistent isolated login server is installed by this rehearsal.
Open My Bookings, Booking Details, Open demo access & history. Check preparing,
reveal, copy (only on a test device), hide, background, resume, logout and expiry.
Verify another account cannot see the previous code. Cancel a separate eligible
booking and confirm the code disappears before provider removal. Confirm the
copy action uses only the OS clipboard. Clipboard history is under device control.
Never take screenshots containing revealed digits.
