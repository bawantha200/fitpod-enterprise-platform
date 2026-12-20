# Unified Staff Portal Phase 03 isolated implementation

## Scope and local host

The operational router lives in `backend/src/routes/operationalStaffRoutes.js`. The normal Express app does not import or mount it. The isolated HTTP and Chrome fixtures mount it at `/api/staff` on a localhost origin they own. They create a fresh PostgreSQL cluster, verify the loopback address, fixture principal, database name and resolved temporary data directory, and then install schema and synthetic accounts. The fixtures never select a database URL from the environment. The common Admin and Customer entry points retain their existing protocols.

## Session and authentication

The Staff login validates an email and password, bounds credential input and bcrypt work, and rechecks the Staff account and profile under lock before issuing a session. Operational eligibility excludes legacy Admin profiles and Customer accounts. It uses a 256-bit opaque cookie scoped to the Staff router's session store. `__Host-fitpod-operational-staff` is Secure, HttpOnly, SameSite=Strict and host-only. A namespaced cookie, session store, header and CSRF origin check give the opaque credential its audience. A submitted Admin or Customer bearer cannot authenticate a Staff request. Host checks, same-origin mutation checks and the Staff request header precede session access. The router returns no credential in JSON. Only a SHA-256 digest is stored in PostgreSQL. Browser storage carries nonsecret sign-out and update hints, and carries the existing layout preference.

The isolated implementation uses an opaque cookie on Staff operations and a read-only refresh/restore instead of the Admin protocol's access bearer and rotating refresh family. Multiple tabs in the same profile share one cookie, while distinct browser profiles keep their own cookies. Web Locks serialize login and logout cookie changes in the browser. A confirmed logout revokes the server row and expires the cookie. Reachable peer tabs suppress protected content on the pending logout signal and recheck on completion. The client retries a failed logout on request. The server remains authoritative when tabs cannot coordinate. Review the credential lifetime, hosting topology, and coordination failure modes before any production activation. [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

An active session satisfies both `now < last_activity_at + 30 minutes` and `now < created_at + 12 hours`. The deadline is the earlier of the two. Equality is expired. A warning appears in the final two minutes. In this isolated phase, **Continue Session** is the explicit activity action. UI clicks, refresh, polling, tab restoration and menu requests do not extend idle lifetime. Continuing before expiry advances the idle deadline only, with an absolute cap. An account suspension, deactivation, deletion or password change invalidates Staff access. Existing session rows are revoked on account lifecycle changes, including changes followed by reactivation.

## API

All paths below start with `/api/staff`. Send the header `X-FitPod-Operational-Staff: v1` on same-origin requests. JSON payloads use `application/json`. Responses contain `{data}` on success, an HTTP 204 for confirmed sign-out, or a generic `{message}` for errors. Responses use `Cache-Control: no-store`.

| Method and path | Inputs and output |
| --- | --- |
| POST `/auth/login` | `{email,password}`. Sets the isolated Staff cookie and returns `{id,name,employeeCode,permissions,expiresAt,absoluteExpiresAt,serverNow}`. |
| GET `/auth/me`, GET `/auth/session`, POST `/auth/refresh` | Verify the Staff cookie and return current identity, permission and deadline fields. All three leave activity timestamps untouched. |
| POST `/auth/activity` | Extend idle time for a currently valid session and return identity and deadlines. |
| POST `/auth/logout` | Revoke the cookie's session and clear the cookie. A missing session is already signed out. |
| GET `/cafe/menu` | Requires `cafe.menu.read`. Returns items grouped by their category IDs, with display names, prices, images, manual `isAvailable`, `publiclyListed`, and opaque row `version`. |
| GET `/cafe/categories` | Requires `cafe.categories.read`. Returns active category IDs and names. |
| PATCH `/cafe/menu/:itemId/availability` | Requires both page read grants plus `cafe.menu.set_availability`. Only `{isAvailable,version}` is accepted. Returns the updated item. A stale version yields 409 and a missing or excluded item yields 404. |

401 denotes absent, expired or ineligible Staff credentials. 403 denotes missing current permission or rejected origin context. Bad input yields 400, contention or temporary failure can yield 503, and bounded login/request limits can yield 429. The write service locks the operational grant tables while resolving the write, serializes changes on the catalogue row, and atomically records the authenticated actor, prior and new flags, and audit timestamp. A same-value request with a current version is a no-op. Retry a stale write only after reviewing current data.

## Role and catalogue boundaries

Operational access uses the existing RBAC repository's distinct union of active operational role grants. The stored Staff session identifies a Staff account and carries no role or grant snapshot. Current grants are resolved on authentication, restoration and every protected operation. Admin capabilities remain outside operational access, including independently rejecting the `admin.` namespace. The frontend re-evaluates current permissions on restore and denies direct routes with missing grants. It mounts only the Menu & Availability implementation. The remaining five Café and eight Inventory destinations retain their canonical paths, visibility rules and honest unavailable states. Legacy redirects preserve Staff destinations. Existing operational views and developer fixtures were kept in their original feature directories.

The menu uses the same `cafe_items.is_available` flag and active category rule as public catalogue reads. The flag removes an item from the public catalogue when Out of Stock and permits consideration again when In Stock. This phase does not introduce order creation, payment, cancellation, inventory transactions or recipe validation. Ingredient-based availability is a separate future integration and is not inferred from fixtures. The SQL update touches only manual availability and its row version. The fixture verifies the public repository and unchanged raw material quantity.

## Schema, rollback, qualification

`20261217_staff_portal_isolated.sql` creates the Staff session and audit tables, profile linkage, and a Staff-only revocation trigger. Its guarded rollback refuses an active session or a populated audit trail. Both scripts require the verified fixture connection marker, loopback address, and fixture principal. The test runner validates the physical temporary directory before setting the marker. The disposable fixture relaxes its legacy role-name check to create synthetic roles for multi-role tests. The migration never alters the legacy role-name or profile-role constraints. The compatibility provisioning path, Admin schema and production auth authority are outside this migration.

To qualify locally, set the PostgreSQL and Chrome binary locations in the current PowerShell process and run these commands from the respective folders.

```powershell
# backend
node --test --test-reporter=spec tests/operationalStaff.postgres.test.js

# web-app
$env:FITPOD_STAFF_BROWSER_MODE = 'isolated'
node tests/adminSession.browser.mjs
Remove-Item Env:FITPOD_STAFF_BROWSER_MODE
$env:FITPOD_ADMIN_BROWSER_MODE = 'browser-v1'
node tests/adminSession.browser.mjs
```

Both browser modes use a disposable profile. The Staff mode exercises the actual isolated operational backend and the public catalogue query, then checks the existing frontend flows with mock APIs. Admin browser-v1 mode mounts the unchanged Admin session backend with its own PostgreSQL fixture. The launchers use `FITPOD_STAFF_SESSION_PG_BIN` and `FITPOD_CHROME_BINARY`, respectively.

Phase 04 requires approval for the next operational feature and its data contract. Before production Staff access, separately approve role-name/schema evolution, recovery and audit retention, scoped deployment and authentication isolation, security review of the cookie contract, data roles and rollout, and production rehearsal. Inventory persistence and ingredient eligibility are dependencies for live ordering. POS payments, protected cancellations/refunds, staff provisioning and role-management interfaces retain separate policy and approval gates.

## Changed files

| Area | Paths |
| --- | --- |
| Staff backend | `backend/src/routes/operationalStaffRoutes.js`, `backend/src/services/staffPortalService.js`, `backend/src/repositories/staffPortalRepository.js`, `backend/src/repositories/staffMenuRepository.js` |
| Shared public catalogue query | `backend/src/repositories/cafeRepository.js`, `backend/src/repositories/cafePublicMenuRepository.js` |
| Isolated SQL | `backend/database/migrations/20261217_staff_portal_isolated.sql`, `backend/database/rollbacks/20261217_staff_portal_isolated.sql` |
| Staff frontend authentication | `web-app/src/staff/auth/StaffAccess.jsx`, `web-app/src/staff/auth/StaffLoginPage.jsx`, `web-app/src/staff/auth/StaffSessionProvider.jsx`, `web-app/src/staff/auth/staffApi.js`, removed `web-app/src/staff/auth/staffPreview.js` |
| Staff frontend shell | `web-app/src/staff/routes.jsx`, `web-app/src/staff/layout/StaffLayout.jsx`, `web-app/src/staff/features/profile/StaffProfilePage.jsx` |
| Staff feature views | `web-app/src/staff/features/cafe-management/StaffMenuPage.jsx`, `web-app/src/staff/features/cafe-management/useStaffMenu.js`, `web-app/src/staff/features/cafe-management/CafePlaceholderPage.jsx` |
| Qualification | `backend/tests/fixtures/operationalStaffFixture.js`, `backend/tests/operationalStaff.postgres.test.js`, `web-app/tests/adminSession.browser.mjs`, `web-app/tests/cafeOrdering.test.js`, `web-app/tests/staffNavigation.test.js` |
| Contracts and handover | `backend/docs/staff-portal-phase-03-isolated.md` |

