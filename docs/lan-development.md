# FitPod Android development over Wi-Fi

Use **Simple LAN** for daily development on Windows. All six developers can use the same approved development APK with their own backend and Metro. See the [booking and sandbox payment checks](lan-booking-payment-verification.md) for device results and pending orders.

**HTTP is visible to other devices on the network.** Use a trusted private Wi-Fi network, isolated test data, disposable test credentials and sandbox accounts. Keep production passwords, customer data, Google accounts and payment credentials out of this workflow. Choose Secure LAN or USB for HTTPS.

## One-time setup

1. Use the reviewed team checkout, Node 22 and Windows PowerShell. Run `npm ci` in `backend` and `customer-mobile`. Run it in `web-app` if you use Vite. Repeat after pulling lockfile changes.
2. Register your approved development database bundle using the [restricted database setup](../backend/docs/local-development-database.md#one-time-windows-setup). The existing registration script records a DPAPI bundle path for your Windows account. Simple LAN uses the same three restricted roles and branch checks. Confirm the branch contains isolated test data before using HTTP. Use only the approved development provider settings and sandbox merchant configuration.
3. Install the [shared EAS development APK](https://expo.dev/accounts/bawanthas-team/projects/fitpod/builds/119cd8ef-6d17-4958-b78b-dbc2636d6b90) once. Check the SHA-256 below and the signing identity with the build owner. If Android asks for permission to install from the distribution source, grant it for installation and revoke it afterward. Open the FitPod development client. The Simple LAN APK needs no certificate files or phone-wide trust changes.
4. For sandbox payments, complete the [personal ngrok setup](#optional-payhere-sandbox-setup) once on each computer.

## Daily startup

Connect your phone and computer to the same trusted Wi-Fi. From the repository root, start the backend in one terminal.

```powershell
cd backend
npm run dev:lan
```

Wait for **FitPod Backend ready** and **Customer API ready on Simple LAN**. From the repository root, start Metro in a second terminal.

```powershell
cd customer-mobile
npm run start:lan
```

Check that both terminals show the same interface and IP. Wait for **Metro ready**, then open the shared APK and scan the Expo QR code. Edit a JavaScript screen and check Fast Refresh. Simple LAN needs neither a USB connection nor Developer Options.

The launcher selects an active private IPv4 address, preferring Wi-Fi and filtering common virtual adapters. The phone uses the bundle host on port 8098 and checks it against the launcher’s Customer API address on port 5105. Neither command requires an IP edit.

## Optional PayHere sandbox setup

Each of the six developers uses their own free ngrok account and its assigned HTTPS development domain. Install the current ngrok v3 agent from the [Windows install page](https://ngrok.com/download/windows), open a terminal on the same Windows account used for FitPod, and run the following once with your own token.

```powershell
ngrok config add-authtoken YOUR_AUTHTOKEN
ngrok config check
```

Keep the authtoken in ngrok’s local config. In the PayHere Sandbox dashboard, confirm that `com.fitpod.customer.dev` is registered for the approved sandbox merchant. Use the corresponding mobile secret as `PAYHERE_MERCHANT_SECRET` in the backend’s private configuration. Keep `PAYHERE_MERCHANT_ID` and the existing `PAYHERE_WEB_MERCHANT_SECRET` set to the approved sandbox credentials too. The web secret belongs to the registered web integration. Keep both secrets on the backend.

Use the same two daily commands for payments. No separate ngrok command, manual IP edit or developer-specific APK is needed. `npm run dev:lan` starts the dedicated callback listener on `127.0.0.1:5003`, starts its own ngrok agent using that account’s assigned domain, and checks that HTTPS reaches this instance’s callback path. When the terminal shows **Sandbox callback listener ready**, **ngrok HTTPS tunnel ready**, and **PayHere sandbox ready**, the phone can start a new sandbox checkout. Metro and the APK use the same LAN connection as before.

The verified notification URL is attached to each newly issued order in the local Customer API. Six developers can use the same test database and APK concurrently. Each new order uses the initiating developer’s URL, and another launcher cannot overwrite it. PayHere uses the callback URL supplied for the original checkout. A pending order is checked by its existing reference. If it changes, restore the original endpoint for provider delivery or keep checking payment status while the order is reconciled. Keep a separate disposable test customer for each developer.

The callback listener accepts only `POST /api/wallet/payhere/notify` with form-encoded notifications. The app validates PayHere’s signature and merchant, matches the amount and currency to the stored order, and settles through the existing transactional payment flow. A completed SDK callback starts status checks. The phone shows success after backend confirmation. Duplicate callbacks must not credit the wallet twice. During financial maintenance, verified receipts are held for review. Keep the callback listener on loopback and the ngrok target on port 5003. Simple LAN payment routing applies only to the protected development launcher.

Use Ctrl+C in each terminal to stop the backend and Metro. The backend closes its callback listener and stops its own ngrok agent. Other ngrok processes retain ownership of their sessions. A clean restart uses the same two startup commands.

### PayHere troubleshooting

- **ngrok missing or unauthenticated** — install ngrok on PATH, authenticate it locally, then open a fresh terminal and restart the backend. If another agent already uses your assigned endpoint or callback port, identify its owner before stopping it. Use a single Simple LAN backend per machine.
- **HTTPS endpoint unavailable** — check internet access and the backend’s readiness output. The launcher retries, rechecks a changed endpoint and verifies delivery before issuing a new order. An unavailable tunnel disables new PayHere checkouts and top-ups. Other Customer operations, including wallet-funded booking, can continue.
- **Checkout closes immediately** — record only the fixed `PayHere checkout` stage from Metro or the pending-payment message. On Simple LAN, Metro prints `SDK_WRAPPER_READY` when FitPod loads the instrumented Android wrapper. `SDK_NETWORK_ERROR`, `SDK_PARAMETER_VALIDATION`, `SDK_MERCHANT_OR_APP_ERROR`, and `SDK_START_FAILED` describe different failure families. Compare the app registration and sandbox credential assignment in the PayHere dashboard. Use **Check payment status** for pending attempts. Share stage labels without customer details, credentials or raw SDK payloads.
- **Existing APK** use the build identified below. Older builds may log the checkout request. The shared build has the native logging correction. Metro delivers JavaScript updates and the backend supplies the verified callback URL at checkout.

### Troubleshooting

**Chrome reaches Metro but FitPod cannot connect** — Stop only Metro with Ctrl+C. Keep the backend running and restart Metro from `customer-mobile` with `npm run start:lan -- --trace`. After **Metro ready**, open the displayed Metro address with `/status` appended in Chrome. Then scan the current QR from FitPod. The relay prints only connection events, fixed endpoint names, methods and status codes. It omits headers, query values and bodies.

- A browser request should produce `GET /status 200`. The Android launcher should then request `HEAD /` and `GET /`, followed by `GET /index.bundle` and a `GET /hot 101 WebSocket upgrade`. The first two requests retrieve the manifest. Expo can advertise the relative path `index.bundle`, which the Android launcher resolves against the manifest address.
- **Android 17 and HyperOS 4** — If Chrome produces a trace but FitPod sends no request, check **Settings → Apps → FitPod → Permissions → Local network**. On a Redmi Note 15 Pro+, FitPod failed even though the setting showed **Allowed**. Re-granting this permission restored QR loading with the same shared APK.
  1. Set **Local network** to **Don’t allow** for FitPod only, then force-stop FitPod.
  2. Reopen FitPod and allow Local network when prompted. If no prompt appears, restore **Allow** in Settings and reopen FitPod.
  3. Scan the current Metro QR and confirm that the app loads. This recovery is only for the failure above. The shared development APK targets API 36 and declares `ACCESS_LOCAL_NETWORK`. [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission)
- If FitPod reaches the relay, use the last method, endpoint and status to identify the failing step. Share only the `[FitPod LAN]` lines and the visible error. Stop the trace with Ctrl+C and use `npm run start:lan` for ordinary development.

- **New network or DHCP lease** — stop both commands, restart the backend first and scan the new QR code. The Simple LAN server creates a fresh test signing key at startup, so sign in again if prompted.
- **Session after a backend restart** — FitPod clears the rejected Simple LAN session and opens sign-in. If the app reports too many session checks, wait for the indicated retry period. Session checks and sign-in each retain their own rate limit.
- **Multiple adapters** — set `$env:FITPOD_LAN_INTERFACE = 'Wi-Fi'` in both terminals using the exact name shown by the launcher. Clear it with `Remove-Item Env:FITPOD_LAN_INTERFACE`. Choose an adapter with a single private IPv4 lease.
- **Connection failure** — confirm both devices are on the same subnet, disable guest-network isolation by choosing a trusted network that permits device communication, and check that the backend is running. Check occupied ports with `Get-NetTCPConnection -State Listen`. Restart Metro with `npm run start:lan -- --clear` if the bundle is stale.
- **Windows Firewall** — keep the firewall enabled. If blocked, an administrator can add a rule for Node, the Wi-Fi interface, Private profile and local subnet. Replace `Wi-Fi` with the adapter name.

```powershell
New-NetFirewallRule -DisplayName 'FitPod Android LAN development' -Direction Inbound -Action Allow `
  -Profile Private -InterfaceAlias 'Wi-Fi' -RemoteAddress LocalSubnet -Protocol TCP `
  -LocalPort 5105,8098 -Program (Get-Command node.exe).Source
```

Keep 5106, 5173 and 8099 local. Avoid router port forwarding.

## Optional Secure LAN and USB

| Mode | Backend | Mobile | APK |
| --- | --- | --- | --- |
| Simple LAN | `npm run dev:lan` | `npm run start:lan` | `development` |
| Secure LAN | `npm run dev:lan:secure` | `npm run start:lan:secure` | `development-secure` with enrolled CAs |
| USB | `npm run dev` | `npm start` | Existing USB-trusted APK or `development-secure` |

Stop both services before switching. The commands override the profile for the current process and leave the registered USB default intact. Set `FITPOD_LOCAL_PROFILE` to `lan`, `lan-secure` or `usb` when choosing a profile explicitly.

**Web, Admin and Staff** use the existing [loopback HTTPS setup](local-development-setup.md#1-local-https-for-the-web-app). Simple LAN starts without web certificates. When the loopback certificate and key are present, the existing secure browser API runs on `127.0.0.1:5106` with its normal signing and Staff requirements. Run `npm run dev` in `web-app` and open `https://localhost:5173`. Keep the web proxy on verified HTTPS.

**Secure LAN** requires the loopback setup and a dedicated LAN CA. From the repository root, run once with OpenSSL on PATH.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File backend/scripts/setup-lan-tls.ps1
```

Send only the public `%LOCALAPPDATA%\FitPod\lan-https\ca.pem` and its printed SHA-256 fingerprint to the build owner. The secure APK uses approved public PEM bundles through `FITPOD_ANDROID_LAN_CA_FILE` and `FITPOD_ANDROID_DEBUG_CA_FILE` for LAN and USB respectively. USB uses the public `local-https\ca.pem`. Keep private keys on their original machines. Secure LAN automatically renews the two-day IP certificate at startup when the address changes or fewer than 12 hours remain.

**USB** uses ADB reverse for 5105 and 8098. Follow the [USB device guide](../backend/docs/local-development-database.md#usb-and-metro). The phone resolves localhost to itself, so the USB mappings are necessary. The certificate-free Simple LAN APK lacks the private loopback trust required by USB HTTPS. Both APK profiles use the same application ID. Switching APKs may require reinstalling if the signatures differ.

## Build owner

The `development` profile uses `FITPOD_SIMPLE_LAN_DEBUG=true`, internal distribution, Expo development client, Android APK and `:app:assembleDebug -PfitpodTrackBAllowProviderAuth=true`. It needs neither CA variable. Keep the reviewed `app.config.js` in the build inputs so the existing EAS project, package `com.fitpod.customer.dev` and scheme `exp+fitpod` resolve consistently. The older generated Android folder uses a different identity. Use clean generated sources for each build profile.

**After explicit approval**, run once from `customer-mobile`.

```powershell
npx eas-cli build --platform android --profile development
```

Verify the signing identity, merged manifest, deep link, native Google authentication and PayHere integration before distributing the APK. Keep database URLs, API secrets, private keys and signing credentials outside the APK. Use a separate approved `development-secure` build for certificate-based workflows.

JavaScript, screens, UI, backend changes, test data, DHCP changes and reinstalling unchanged dependencies need no new APK. Rebuild or evaluate a rebuild for Expo SDK or native dependency upgrades, native Android code, manifest, identifier, scheme, plugin or network policy changes. Changing the approved CA list requires a replacement secure APK only.

## Security and verification

- The launcher runs Expo Metro on loopback with `--localhost`. The launcher advertises the standard dev-client QR through Expo’s proxy URL. The HTTP and WebSocket relay listens on the selected address at 8098, forwarding to Metro on `127.0.0.1:8099`. Simple LAN checks the local subnet and rejects an unexpected health response or redirect.
- Android network security XML has no dynamic IP range or port rules. Simple LAN therefore permits cleartext in the **debug** base policy. Its OkHttp provider restricts HTTP to private IPv4 on 5105 and 8098, requires `/api/` on 5105 and blocks redirects. Other native networking stacks may use the broader debug permission. HTTPS retains system trust and hostname checks. Preview and production exclude the Simple LAN provider and policy.
- The backend checks the approved development endpoint, roles, branch and existing booking isolation gates. It pauses jobs, forces sandbox payments, restricts the mobile listener to Customer operations and keeps callbacks and diagnostics out. Simple LAN uses separate mobile session storage and rejects live PayHere orders. HTTP offers no transport confidentiality or server authentication.

**Shared Android APK** [EAS build 119cd8ef-6d17-4958-b78b-dbc2636d6b90](https://expo.dev/accounts/bawanthas-team/projects/fitpod/builds/119cd8ef-6d17-4958-b78b-dbc2636d6b90) finished on 27 December 2026 with the `development` profile, version 1.0.0, version code 1 and package `com.fitpod.customer.dev`. The downloaded artifact has SHA-256 `63cef001e2f9a5b6e95eedd888932466e9bc2854ebbd5fab92f9f465a63fb173`. It is a debuggable APK with the development network policy and no bundled JavaScript or developer-specific LAN URL. The compiled PayHere bridge logging method returns immediately and the bridge contains no Android log calls. Preview and production use `com.fitpod.customer` and require HTTPS.

**Physical phone** On a Xiaomi Redmi Note 15 Pro+ running Android 17 and HyperOS 4, the user confirmed QR loading, automatic network selection across Wi-Fi networks, authentication, stale session recovery, individual booking, wallet payment and automatic ngrok startup. Direct PayHere booking produced a confirmed booking and passcode. PayHere top-up updated the wallet balance and history. Metro showed `PayHere checkout SDK_START` followed by `PayHere checkout completed`. See the [payment checklist](lan-booking-payment-verification.md) for reconciliation.

**Local verification** The mobile suite passed 127 tests and lint checked 153 files. Focused backend and web tests covered the LAN profiles, authentication, booking, payments and HTTPS proxy. Disposable PostgreSQL tests covered settlement, duplicate callbacks, retirement compatibility and booking enforcement. The running ngrok endpoint and loopback intake both rejected GET with HTTP 405 and allowed POST only. These are development sandbox results.

## Files changed for Simple LAN

- Shared — `scripts/lan-development.cjs`, `scripts/read-local-development-profile.cjs`.
- Backend — `backend/package.json`, `backend/scripts/start-development.cjs`, `backend/scripts/start-usb-development.ps1`, `backend/src/server.js`, `backend/src/config/localCustomerApi.js`, `backend/src/modules/customer-identity/controllers/authController.js`, `backend/src/shared/db/bookingPools.js`.
- Android and Metro — `customer-mobile/package.json`, `customer-mobile/eas.json`, `customer-mobile/plugins/withUsbDebugTrust.js`, `customer-mobile/plugins/LanTrustProvider.kt`, `customer-mobile/scripts/start-development.cjs`, `customer-mobile/scripts/lan-metro.cjs`.
- Mobile API, session and payments — `customer-mobile/src/config/api.js`, `customer-mobile/src/config/apiUrl.cjs`, `customer-mobile/src/services/api/apiClient.js`, `customer-mobile/src/services/authSessionService.js`, `customer-mobile/src/services/nativeCustomerAuth.js`, `customer-mobile/src/features/payments/payHereSdk.js`.
- Tests — `backend/tests/adminDevelopmentStartup.test.js`, `backend/tests/localCustomerApi.test.js`, `backend/tests/localDevelopmentStartup.test.js`, `backend/tests/staffAuthorizationConfig.test.js`, `backend/tests/walletPayhere.test.js`, `customer-mobile/test/trackB2.test.cjs`, `customer-mobile/tests/apiUrl.test.cjs`, `customer-mobile/tests/lanDevelopment.test.cjs`.
- Guide — `docs/lan-development.md`.
