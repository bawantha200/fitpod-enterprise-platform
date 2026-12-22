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
- Customer mobile checkout retains payment selection as context and no longer requires the mock wallet balance or synthetic Booking lookup for Café checkout. Expo Web uses HTTPS; native mobile requires an explicitly configured trusted HTTPS URL.
- The TLS helper uses a verified OpenSSL configuration process-locally, checks DACLs before key generation, refuses incomplete existing TLS sets, verifies certificate names/key pairing/expiry, and imports the CA only if absent.

## Verification

- Backend focused suite: **48 passed, 0 failed, 0 skipped, 0 cancelled**. It used local fixture configuration and mocked database calls; no database was contacted.
- Web suite: **149 passed**; full ESLint passed; production build passed with the existing large-chunk advisory. The test run logged a local WebSocket port collision warning, but tests completed successfully.
- Customer mobile suite: **90 passed**; lint passed (137 files parsed, 605 static references checked).
- Relevant backend `node --check` checks passed; `git diff --check` passed with line-ending warnings only.
- Vite served `https://localhost:5173/cafe-order` with strict local CA and hostname verification: **HTTP 200**.
- Expo Web served `http://localhost:8081`: **HTTP 200**.
- Vite `/api/cafe/menu` returned **HTTP 502** because backend port 5001 is not running. No real API result was claimed.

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

At review start, `Prabhashi` was at `13050a71ccd4e38bdbc655f754deba9c841bc250`, equal to `origin/Prabhashi`; the pending work comprised 16 modified tracked files and 10 untracked files. Both existing stashes were preserved. No `.env` file was tracked or staged; `web-app/dist` is ignored generated build output. Commit/push and latest-main integration results will be appended after those operations are verified.

The remaining blocker is the approved non-production database configuration and preflight. Payment handoff/cancellation and Booking association remain external contract decisions; Module 05 must define any future cost/inventory integration.
