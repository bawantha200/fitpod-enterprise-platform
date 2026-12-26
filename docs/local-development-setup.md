# Local development setup

This guide describes the supported local setup for the Backend, web app and Customer mobile app. It does not grant database access or make a database migration safe to run. Keep all local `.env` files outside Git.

## 1. Local HTTPS for the web app

On Windows, run the repository helper from the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File backend/scripts/setup-local-web-tls.ps1
```

The helper uses OpenSSL installed on `PATH`, verifies a configuration file adjacent to that executable, and uses a process-only OpenSSL configuration override. It writes the CA and localhost certificate/key under `%LOCALAPPDATA%\FitPod\local-https`, protects a newly created directory with a current-user-only DACL, checks the certificate/key pair and the `localhost` and `127.0.0.1` names, checks expiry, and imports the CA only when its thumbprint is not already in the current user's Trusted Root store. Existing or partial certificate files are never overwritten. If the certificate is within 14 days of expiry, inspect and securely archive the complete TLS directory before rerunning the helper; do not delete or replace individual key files.

The generated key and CA files are local secrets. Never copy them into this repository, attach them to an issue, or commit them.

## 2. Web and backend startup prerequisites

The web app uses HTTPS at `https://localhost:5173`. Vite proxies `/api` to the backend HTTPS listener at `https://127.0.0.1:5001`, with certificate and host verification enabled. Do not disable proxy TLS verification. The backend also has its regular HTTP listener (default port 5000); privileged Admin, Staff and Café administration paths are intentionally not served through that listener in secure local mode.

The backend's local development command is `npm run dev` from `backend`; the web command is `npm run dev` from `web-app`. Before running either command, obtain and configure the database target and credentials approved for local development. The backend also needs its Customer signing configuration and a dedicated `STAFF_JWT_SIGNING_KEY` for the local Admin session flow. `FITPOD_SHARED_STAFF_DATABASE_URL` is a separate optional Staff runtime connection and must use the approved restricted Staff role and migration state; do not substitute an owner URL or use the optional Staff Operator Credential Manager entry for ordinary startup. Variable names are defined in `backend/.env.example`; this document does not contain values. Do not copy production credentials or use a previously exposed credential.

Starting the backend is not a database-free operation. Before opening a listener, it reads PostgreSQL catalog metadata for Group Booking schema readiness. Unless `PAID_BOOKING_CANCELLATION_ENABLED=false` is explicitly configured, it also connects and reads refund/wallet schema metadata. After listening, normal startup schedules Booking lifecycle reconciliation every minute and may start the Group Booking dispatcher when the configured schema/feature gates enable it. Those jobs may make writes. Do not change these settings merely to bypass startup; agree on local behavior with the Booking owner. A real Café API run therefore waits on an authorized database target and the module startup checks.

To start after those prerequisites are approved, use separate terminals:

```powershell
Set-Location backend
npm run dev
```

```powershell
Set-Location web-app
npm run dev
```

Then open `https://localhost:5173`. A working Vite page alone does not prove that the API proxy or database-backed Café features work; verify the actual API request after the approved backend starts.

## 3. Database access and migration boundary

Use only the database owner-approved non-production Neon branch, direct/pooled endpoint selection, least-privileged role, database identity, and rotated credential. Connection configuration must retain full certificate and hostname verification. The backend pool removes URL TLS query parameters before passing explicit Node TLS settings (`rejectUnauthorized: true`) to `pg`; `pg` supplies the connection host for Node's default certificate identity check. Do not substitute `sslmode=require` or a relaxed certificate option.

The Stage 5 Café order foundation SQL is a proposal and is not registered in the repository's current Auth/Staff migration workflows. It has not been applied as part of this setup. Before approval, the database owner must compare it with a fresh read-only schema/constraint/index/record review on the exact approved branch, approve a migration registration and recovery plan, and review its DDL lock and data-backfill impact. Do not run it from application startup.

## 4. Customer mobile networking

The lockfile-pinned Expo dependencies are restored with `npm ci` from `customer-mobile`. `EXPO_PUBLIC_API_URL` is the explicit API base variable and must use HTTPS. Expo Web defaults to the local secure backend URL `https://localhost:5001/api`; native builds fail fast unless an approved HTTPS endpoint is configured. The API client rejects HTTP URLs and never falls back to an HTTP LAN address.

The current local certificate covers only `localhost` and `127.0.0.1`, and the backend HTTPS listener binds only to loopback. A physical phone cannot reach that listener as-is. Android USB port forwarding, emulator host aliases, and phone trust of a local CA also need a certificate hostname and trust path the platform accepts. Before testing native mobile against the real API, the API/Auth owner must approve a secure device-access approach (hostname, certificate SAN/chain and trust, bind/firewall scope, and `EXPO_PUBLIC_API_URL`). Do not turn off TLS verification or add a broad insecure development exception to work around this.

For Expo Web on the same Windows host, the secure API URL after the backend is approved and running is `https://localhost:5001/api`. Set `EXPO_PUBLIC_API_URL` to that URL in the local mobile environment for this target. Do not reuse it unchanged on a phone or emulator unless the approved device transport makes `localhost` resolve to the backend and the CA is trusted by that app.

After that contract is approved, start Expo from `customer-mobile` with `npm run web` for Expo Web or `npm start` for a native development client, then verify a real HTTPS API request from the selected target. Expo Web can use the localhost HTTPS API only after the backend HTTPS listener is running and the request succeeds.

## 5. Current verification boundaries

Local static checks and tests can run without the database. They do not establish Neon schema compatibility, authentication against a real identity, Café persistence, or native-device certificate trust. Complete those checks only after database and platform owners approve the exact environment and credentials.
