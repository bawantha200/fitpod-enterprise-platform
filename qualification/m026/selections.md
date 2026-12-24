# Local regression selections

Run each block from the repository root in a separate clean PowerShell process. Existing dependencies, Chrome and PostgreSQL 18 are required. Only use disposable local test infrastructure. Preserve original guards. The grouped output filters show counts. Inspect failures in full before accepting a run. The last selection is the separate M04 reproducer.

```powershell
$env:FITPOD_CHROME_BINARY='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:M02_LOCAL_PG='1'
node qualification/m026/lifecycle.cjs restart
```

```powershell
$env:FITPOD_CHROME_BINARY='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:M02_LOCAL_PG='1'
node qualification/m026/history.cjs
```

```powershell
Set-Location web-app
$env:NODE_ENV='test'
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:FITPOD_CHROME_BINARY='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:FITPOD_ADMIN_BROWSER_MODE='browser-v1'
$env:FITPOD_VERIFY_BOOKING_UI='1'
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
node ../qualification/m026/visual.mjs 2>&1 | Select-Object -Last 34
exit $LASTEXITCODE
```

```powershell
$env:PAYHERE_MERCHANT_ID='fixture'
$env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString()
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:JWT_SECRET=[guid]::NewGuid().ToString()
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
Set-Location backend
node --test tests/adminBookingPricing.test.js tests/bookingAvailability.test.js tests/bookingCreation.test.js tests/bookingDurations.test.js tests/bookingCancellation.test.js tests/bookingLifecycle.test.js tests/paidBookingCancellation.test.js tests/groupBooking.test.js tests/bookingPayhere.test.js tests/twoRoundGroup.test.js tests/groupWallet.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped))'
Set-Location ../web-app
node --test tests/bookingPricingApi.test.js tests/bookingPricingModel.test.js tests/newBooking.test.js tests/groupBooking.test.js tests/customerBookings.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped))'
Set-Location ../customer-mobile
node --test tests/bookingTimeOptions.test.js tests/paidBookingCancellation.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped))'
Set-Location ../backend
$env:M02_LOCAL_PG='1'
node --test --test-concurrency=1 tests/bookingRulesFoundation.test.js tests/bookingTimeline.test.js tests/bookingTimeline.postgres.test.js tests/adminBookingRules.test.js tests/adminBookingRules.postgres.test.js 2>&1 | Select-String '^(not ok|# (18|tests|pass|fail|skipped)|  error:)'
```

```powershell
$env:PAYHERE_MERCHANT_ID='fixture'
$env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString()
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:JWT_SECRET=[guid]::NewGuid().ToString()
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
Set-Location backend
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_ADMIN_BOOKING_PG_BIN=$env:FITPOD_STAFF_SESSION_PG_BIN
node --test --test-concurrency=1 tests/bookingHistory.test.js tests/walletPayhere.test.js tests/adminBookingCalendar.test.js tests/adminBooking.test.js tests/adminBookingExport.test.js tests/payhereSettlement.postgres.test.js tests/bookingBaselinePreflight.test.js tests/adminBooking.postgres.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped)|  error:|  code:)'
Set-Location ../customer-mobile
node --test tests/bookingAccessPass.test.js tests/bookingHistory.test.js tests/groupInvitations.test.js tests/groupInvitationScreen.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped)|  error:)'
Set-Location ../web-app
node --test tests/adminBookingApi.test.js tests/bookingExport.test.js tests/bookingManagement.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped)|  error:)'
```

```powershell
$env:PAYHERE_MERCHANT_ID='fixture'
$env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString()
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:JWT_SECRET=[guid]::NewGuid().ToString()
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
Set-Location backend
$env:FITPOD_PAYHERE_REGRESSION_NEON='0'
$env:FITPOD_STAFF_SESSION_PG_BIN='C:\Program Files\PostgreSQL\18\bin'
$env:FITPOD_ADMIN_BOOKING_PG_BIN=$env:FITPOD_STAFF_SESSION_PG_BIN
node --test --test-concurrency=1 tests/adminBrowserSession.postgres.test.js tests/adminDevelopmentStartup.test.js tests/adminPods.test.js tests/adminRefreshClock.test.js tests/staffAuthorizationConfig.test.js tests/staffSession.test.js tests/staffSessionMigration.test.js 2>&1 | Select-String 'not ok|# (tests|pass|fail|skipped)|  error:|  code:'
```

```powershell
if (!(Select-String -Quiet -Path backend/src/modules/booking/config/bookingRulesPolicy.js -Pattern 'publicationEnabled: false') -or !(Select-String -Quiet -Path backend/migrations/20261222_02_booking_configuration_revisions.sql -Pattern 'CREATE TRIGGER booking_publication_disabled BEFORE INSERT')) {throw 'publication barrier'}
Write-Output 'Both publication guards present'
$env:PAYHERE_MERCHANT_ID='fixture'
$env:PAYHERE_MERCHANT_SECRET=[guid]::NewGuid().ToString()
$env:DATABASE_URL='postgres://127.0.0.1:1/test'
$env:NODE_ENV='test'
$env:JWT_SECRET=[guid]::NewGuid().ToString()
$env:FITPOD_LOCAL_PAUSE_JOBS='true'
Set-Location backend
node --test --test-concurrency=1 tests/customerBookingOptions.test.js tests/adminBookingCalendar.test.js tests/adminBookingPricing.test.js tests/bookingAvailability.test.js tests/bookingCreation.test.js tests/bookingDurations.test.js tests/bookingCancellation.test.js tests/bookingLifecycle.test.js tests/paidBookingCancellation.test.js tests/groupBooking.test.js tests/bookingPayhere.test.js tests/twoRoundGroup.test.js tests/groupWallet.test.js tests/bookingHistory.test.js tests/bookingTimeline.test.js tests/adminBookingRules.test.js 2>&1 | Select-String '^(not ok|# (tests|pass|fail|skipped)|  error:|  code:)'
```

```powershell
if (!(Select-String -Quiet -Path backend/src/modules/booking/config/bookingRulesPolicy.js -Pattern 'publicationEnabled: false') -or !(Select-String -Quiet -Path backend/migrations/20261222_02_booking_configuration_revisions.sql -Pattern 'CREATE TRIGGER booking_publication_disabled BEFORE INSERT')) {throw 'publication barrier'}
Write-Output 'Both publication guards present'
Set-Location customer-mobile
npm.cmd run lint 2>&1 | Select-Object -Last 12
npm.cmd test 2>&1 | Select-String 'not ok|# (tests|pass|fail|skipped)|  error:'
Set-Location ../web-app
$files=git diff --name-only --relative -- src/customer tests/customerLayout.browser.mjs tests/fixtures/newBooking.mjs tests/newBooking.test.js 2>$null
node_modules/.bin/eslint.cmd $files tests/fixtures/datedBooking.mjs 2>&1 | Select-Object -Last 22
if ($LASTEXITCODE) {exit 1}
Set-Location ..
Set-Location web-app
node --test --test-concurrency=1 tests/admin*.test.js tests/booking*.test.js tests/unifiedAdminRouting.test.js tests/newBooking.test.js tests/customerBookings.test.js tests/groupBooking.test.js 2>&1 | Select-String 'not ok|# (tests|pass|fail|skipped)|  error:|  code:'
if ($LASTEXITCODE -ne 0) {exit 1}
node_modules\.bin\eslint.cmd src/admin/features/booking-rules src/admin/routes.jsx src/admin/layout/adminMenu.js tests/bookingRules.test.js tests/fixtures/bookingRulesBrowser.mjs
if ($LASTEXITCODE -ne 0) {exit 1}
node node_modules/vite/bin/vite.js build 2>&1 | Select-String 'built in|error during|error:'
exit $LASTEXITCODE
```

```powershell
Set-Location web-app
node --test tests/websiteContentIntegration.test.js
```
