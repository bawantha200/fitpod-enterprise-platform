# Café Module 04 Completion and Runtime Report

**Updated:** 2026-12-22
**Branch:** `Prabhashi`

## Delivery scope

This checkpoint covers Café backend order/report corrections, a reviewed but unapplied schema proposal, Customer mobile payment-context cleanup and secure local HTTPS/API startup documentation. It preserves Payment, Wallet, Booking, Authentication/Staff and Inventory ownership. The Café flow sends selected payment method as context only; it does not execute payment, verify payment, deduct wallet balance, refund, or mark an order paid. Café does not persist a Booking association or deduct inventory.

## Implementation

- Café Customer/Staff/Admin order and reporting APIs remain in the modular Café backend and use shared authentication/RBAC. Public catalogue reads remain public; protected API routes enforce their server-side access checks.
- Order creation reloads authoritative prices/availability in a transaction, locks both item and category rows, and preserves selling-price snapshots. Category deletion checks current and historical references. Historical reads use a safe fallback when a removed item has no name snapshot.
- Report SQL uses completed-order selling totals and stored item selling-price snapshots. It does not calculate cost, profit or margin.
- `backend/migrations/20261215_cafe_order_foundation.sql` has stronger catalog-definition, profile uniqueness and order-type/status checks, snapshot fallback behavior and restrictive status-history retention. It remains an unregistered proposal.
- The latest main integration also includes `backend/migrations/20261222_cafe_order_foundation_shared.sql` and its guarded migration runner. Neither that migration nor the older proposal was executed in this work; database deployment state remains unverified.
- Customer mobile checkout retains payment selection as context and no longer requires the mock wallet balance or synthetic Booking lookup for Café checkout. Expo Web uses HTTPS; native mobile requires an explicitly configured trusted HTTPS URL.
- The TLS helper uses a verified OpenSSL configuration process-locally, checks DACLs before key generation, refuses incomplete existing TLS sets, verifies certificate names/key pairing/expiry, and imports the CA only if absent.

## Verification

- Backend Café suite after main integration: **50 passed, 0 failed, 0 skipped, 0 cancelled**. It used a process-only loopback fixture URL and mocked database calls; no database was contacted.
- Web suite after main integration: **150 passed**; full ESLint passed; production build passed with the existing large-chunk advisory. Tests logged a local WebSocket port collision warning on port 24678, but completed successfully.
- Customer mobile suite: **90 passed**; lint passed (137 files parsed, 605 static references checked).
- Backend `node --check` checks and staged/working-tree `git diff --check` passed.
- Vite served `https://localhost:5173/cafe-order` with the local CA explicitly trusted and TLS verification enabled: **HTTP 200**.
- Expo Web served `http://localhost:8081`: **HTTP 200**.
- Vite `/api/cafe/menu` could not reach the backend (`ECONNREFUSED` at `127.0.0.1:5001`). The backend HTTPS listener is not running, and no live API result is claimed.

## Database and migration status

The read-only preflight stopped before connecting because `TEST_DATABASE_URL` and `TEST_DATABASE_NEON_BRANCH_ID` are missing. The primary database target was previously identified as production; it was not contacted. No schema, constraints, historical rows, privileges or relation sizes were live-verified. No DDL was executed and the Café proposal was not registered.

Before backend/API runtime testing, the database owner must supply an approved non-production target and rotated local credential, with a matching branch identifier and `sslmode=verify-full`. The preflight must verify TLS, database, branch and endpoint identity before catalog or aggregate queries. After reviewing actual results and the migration's table-size, lock, data and recovery implications, the exact DDL operation must receive separate explicit approval. Do not run migrations during application startup.

## Runtime commands after prerequisites

Backend, from the repository root:

```powershell
Set-Location backend
npm run dev
```

This is blocked until approved non-production database configuration is available and startup-owned Booking checks/jobs are confirmed safe for that target. Do not point startup at the known production database or disable required checks/jobs as a shortcut.

Web, after backend prerequisites are met:

```powershell
Set-Location web-app
npm run dev
```

Open `https://localhost:5173/cafe-order`. Vite proxies `/api` to `https://127.0.0.1:5001` with certificate verification enabled.

Expo Web, after backend prerequisites are met:

```powershell
Set-Location customer-mobile
npm run web
```

Use `EXPO_PUBLIC_API_URL=https://localhost:5001/api` for this host. Native devices require an approved device-reachable HTTPS hostname, matching certificate SAN/trust, API bind/firewall scope and explicit API URL; loopback-only certificate configuration is not sufficient for a phone.

## Git state and next integration

The Café implementation checkpoint `0752dab90b6a4cb6f2c3343288474cd55b670c67` was pushed to `origin/Prabhashi` before integrating main. The latest main reference `ce12c8698181519d50fa55dece2399e9740e19bf` was merged in normal merge commit `f1f20a20f51a40f5f5fd2ba8413de625e0750efc`; its parents are the Café checkpoint and the main commit. The merge resolved three conflicts: the Café report query contract, historical category deletion guard, and Customer ordering test. The merged branch push succeeded to `origin/Prabhashi`.

The two pre-existing stashes remain present, and `backup/Prabhashi-before-main-merge` remains at its original commit. No `.env` file or private key was staged. No database was contacted and no migration was executed. The current remaining blocker is the approved non-production database configuration and read-only preflight. Payment handoff/cancellation and Booking association remain external contract decisions; Module 05 must define any future cost/inventory integration.
