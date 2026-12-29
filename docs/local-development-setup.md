# Local development setup

Use Git, Node.js 22.16 or a compatible project runtime, and npm. Ask the project lead for the approved development environment files through the team's secure channel. Put them in `backend/.env`, `web-app/.env` and `customer-mobile/.env`. The examples describe available settings. Keep database URLs and signing keys in the backend file. On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

## 1. Local HTTPS for the web app

Install mkcert and run its trust setup as your development user. From the repository root, create the ignored `.local-https` directory and run:

```sh
mkcert -install
mkcert -cert-file .local-https/localhost.pem -key-file .local-https/localhost-key.pem localhost 127.0.0.1
mkcert -CAROOT
```

Copy only `rootCA.pem` from the printed directory to `.local-https/ca.pem`. Keep the CA private key in mkcert's storage. Alternatively, set the absolute `FITPOD_LOCAL_TLS_CERT` and `FITPOD_LOCAL_TLS_KEY` paths in both backend and web environment files and set `FITPOD_LOCAL_TLS_CA` in the web file. This also supports certificates from the existing Windows helper. Vite verifies the backend certificate using this CA.

## 2. Backend and web startup

In separate terminals from the repository root:

```sh
cd backend
npm ci
npm run dev
```

```sh
cd web-app
npm ci
npm run dev
```

Open `https://localhost:5173`. Check `https://localhost:5173/api/health` and use the account assigned to you at `/admin/login` or `/staff/login`. The same-origin proxy uses loopback HTTPS port 5001. The Customer HTTP API listens on loopback port 5000 and excludes privileged routes.

The [database guide](../backend/docs/local-development-database.md) lists all four restricted URLs and the Admin schema contract.

The Stage 5 Café order foundation SQL remains a proposal outside the current Auth and Staff migration workflows. Its rollout requires a separate review of the target schema, constraints, records, DDL locks and recovery plan. Application startup does not apply it.

## 3. Customer mobile

In a third terminal from the repository root:

```sh
cd customer-mobile
npm ci
npm start
```

Open Metro in the approved Expo development client. Set `EXPO_PUBLIC_API_URL` in `customer-mobile/.env` to a device-reachable HTTPS API with a certificate trusted by the client. For a physical Android device, use the USB steps below or the [Secure LAN setup](lan-development.md#optional-secure-lan-and-usb). For Expo Web on the same machine, use `https://localhost:5001/api` and start with `npm run web`.

## 4. Optional Android USB

Use Android platform tools and the approved debug client with the public localhost CA enrolled. From `backend`, run `npm run dev:usb` in place of `npm run dev`. From `customer-mobile`, run:

```sh
adb devices -l
adb reverse --no-rebind tcp:5105 tcp:5105
adb reverse --no-rebind tcp:8098 tcp:8098
npm run start:usb
```

For multiple devices, add `-s SERIAL` after `adb`. Reapply the mappings after reconnecting. The launcher selects `https://127.0.0.1:5105/api` for Customer traffic. For concurrent web development, set `FITPOD_LOCAL_API_TLS_PORT=5106` in `web-app/.env` and restart Vite. Remove the override when returning to standard backend startup.

An existing debug client can be reused with its enrolled CA. If a new CA must be enrolled, the existing Android debug build accepts the public PEM via `FITPOD_ANDROID_DEBUG_CA_FILE`. Keep the CA private key local.
