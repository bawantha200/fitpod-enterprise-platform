# Local release qualification

The release profile pins Neon branch `br-round-mouse-aodgienw` and its direct endpoint. It accepts only the shared, Booking, Booking publisher, Staff and Café runtime logins with verified TLS and channel binding. The profile leaves the original environment files in place. It derives the branch-specific connection settings and generates local signing keys for this process. Use a fresh browser session after switching profiles.

The clone retains the two applied Customer changes and the six rehearsed migrations. Its copy of the historical Booking retirement routine uses the clone's branch predicate. The routine still recognizes exactly the same 18 reviewed bookings. The production definition, security-definer settings, routine grants, and booking and payment records were preserved.

The Backend process permits outbound TCP only to the pinned qualification PostgreSQL endpoint. Scheduled settlement, booking configuration publication, PayHere checkout and callbacks, recovery email, provider refunds, and external Chatbot inference are gated off. Google, Cloudinary, Gemini, and TLS configuration remains in the original environment. Use synthetic customer, Staff, inventory and order data for writes.

## Start in separate PowerShell terminals

From the repository root, start the Backend:

```powershell
Set-Location backend
node scripts/start-release-qualification.cjs
```

Start Web at `https://localhost:5173`:

```powershell
Set-Location web-app
$env:FITPOD_LOCAL_API_TLS_PORT = '5106'
npm.cmd run dev -- --strictPort
```

Start Expo Web at `http://localhost:8081` with the local HTTPS API:

```powershell
Set-Location customer-mobile
$env:EXPO_PUBLIC_API_URL = 'https://localhost:5106/api'
npm.cmd run web -- --port 8081 --offline
```

For an approved Android USB development client with the local CA already trusted, start the Backend with `node scripts/start-release-qualification.cjs --usb`. Run `adb reverse --no-rebind tcp:5105 tcp:5105` and `adb reverse --no-rebind tcp:8098 tcp:8098`, then run `npm.cmd run start:usb` in `customer-mobile`. The standard native USB setup is documented separately. [Local TLS and USB setup](../../docs/local-development-setup.md)

To switch back, stop the qualification processes and close the terminals. The launch overrides are process-scoped and the original environment requires no restoration.
