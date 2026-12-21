# Customer Portal through Phase 05

The owner manually accepted Phases 01 through 04B of the Booking and portal work. Phase 05 is implemented and fixture-tested. Manual acceptance and physical-device testing are outstanding. Phase 04A belongs to Payment and combined Booking and Payment verification is pending.

## Extending the portal

Work in `web-app/src/customer`. The React + Vite app uses feature-based MVVM under `features/{home,bookings,new-booking,group-booking,wallet}`. Place pure domain conversions in `models`, API calls in `services`, request and interaction state in `viewmodels` hooks and presentation in `views`. Share a single hook across presentation variants. Do not fetch separately for each layout.

Register authenticated children in `routes.jsx` under `CustomerLayout`. It renders the outlet and checks the token and CUSTOMER identity through `src/shared/services/auth/authService`. Failed checks return to `/login?next=...`. Use `src/shared/services/api/apiClient` with relative endpoint paths. The server enforces ownership and permissions. Public pages and login use WebsiteLayout.

Coordinate edits to those routes, layout navigation, shared auth and API code, `index.html`, `src/index.css`, `src/routing/{AppRoutes,routeElements}.jsx` and `src/customer/layout/{customer,mobile}.css`. Keep early document initialization and route transitions in sync. Reuse the desktop sidebar, header and local Customer Inter font, compact tablet rail below 1024px and CustomerMobileLayout with system type and bottom tabs at 767px or less. The same phone presentation covers short coarse-pointer landscape screens up to 960px wide and 500px tall.

Use scoped styles and existing tokens such as `--lime` (#b6ff00), `--line`, `--rail`, mobile `--pad` and `--bottom`. Preserve safe areas, dynamic viewport height, stable image and loading dimensions and synchronous media-query selection. Check first paint, refresh, navigation, keyboard and rotation. Target CLS at most 0.1 without masking overflow or adding delays.

## Routes and ownership

| Route | Responsibility |
| --- | --- |
| `/login`, `/customer/login` | Customer sign-in and legacy entry |
| `/customer/home`, `/wallet` | Home shortcuts and existing Wallet integration |
| `/customer/booking/new` | Availability, server pricing, individual hold and recovery. Use `?type=group` for friend eligibility, share review and group creation |
| `/customer/bookings`, `/customer/bookings/:bookingId` | History, filters, details and permitted cancellation |
| `/customer/invitations`, `/customer/invitations/:invitationId` | Incoming invitations, sent list via `?tab=sent` and responses |
| `/customer/bookings/:bookingId/group` | Organizer and participant status, revised consent and settlement progress |
| `/customer/bookings/:bookingId/success` | Confirmation from authenticated server evidence |

Booking owns availability, holds, invitations, second-round consent and confirmation. Use the existing pods, bookings and group-bookings services. Read [Group Booking](group-booking.md) for request keys, exact shares, deadlines and transitions. Read [Payment handoff](booking-payment-handoff.md) before wiring checkout. Payment owns Wallet, checkout and receipt routes, PayHere, financial settlement, reconciliation, history, receipts and financial integration testing. Reuse the portal and Booking workflows. Never infer settlement from a redirect.

## Local setup and verification

From the repository root in PowerShell, run `Set-Location web-app` and `npm.cmd ci` for a fresh checkout. Start the configured local HTTPS API first. Vite expects localhost.pem, localhost-key.pem and ca.pem in `%LOCALAPPDATA%\FitPod\local-https` or local FITPOD_LOCAL_TLS_CERT, FITPOD_LOCAL_TLS_KEY and FITPOD_LOCAL_TLS_CA overrides. Keep keys outside Git. Run `npm.cmd run dev` and open https://localhost:5173/login. The /api proxy targets local HTTPS port 5001 by default. For LAN use a trusted certificate covering the host and the existing LAN setup.

Run from web-app with installed dependencies and Chrome. Adjust the binary path locally.

```powershell
node --test tests/*.test.js src/admin/features/cafe-management/services/*.test.js src/customer/features/cafe-storefront/services/*.test.js
npm.cmd run lint
npm.cmd run build
$env:FITPOD_CHROME_BINARY = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node tests/adminSession.browser.mjs
foreach ($width in 320,360,390,430,768,1024,1440) {
  foreach ($profile in 'cold','slow') {
    node tests/customerLayout.browser.mjs "$env:TEMP\FitPod-portal" prod $profile $width group
    if ($LASTEXITCODE) { throw 'Group browser check failed' }
  }
}
git diff --check
git diff --cached --check
```

For backend unit checks use a disposable PowerShell session in `backend` with dependencies installed. Set DATABASE_URL locally to a non-routable dummy PostgreSQL target for these unit tests. Never run settlement against production.

```powershell
if (-not $env:DATABASE_URL) { throw 'Configure the dummy unit-test target first' }
$env:JWT_SECRET = [guid]::NewGuid().ToString()
node --test tests/groupBooking.test.js tests/groupWallet.test.js tests/twoRoundGroup.test.js tests/bookingAvailability.test.js tests/bookingCreation.test.js tests/bookingDurations.test.js tests/bookingLifecycle.test.js tests/bookingCancellation.test.js tests/bookingHistory.test.js
```

## Release blockers and next work

- TEST_DATABASE_URL was unavailable for Phase 05. Verify live multi-account PostgreSQL behavior in an authorized isolated database, including invitation delivery, cross-client updates, concurrent responses, duplicate protection and automatic financial settlement. Browser actors and unit tests cannot establish these outcomes.
- **Backend security blocker for Smart Pod Access acceptance and production release.** The booking detail query in bookingRepository.js may return a decrypted credential before passcode_valid_from. The web client suppresses early display but cannot protect data already returned. The backend owner must enforce the lower validity bound before returning credentials and verify authorization and both time boundaries.
- Complete Phase 05 owner and phone checks, then coordinate Payment integration. Phase 06 standalone Smart Pod Access remains pending approval. The production build still warns about the large JavaScript bundle.
