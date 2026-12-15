# AUTH-05D.4 Admin persistent session security qualification

## Decision

AUTH-05D.4A replaces the history-entry flag with an atomic, selector-bound tab-storage record. The original finding below records the pre-patch review. The correction keeps the existing backend contract and maintains the production rollout gates for staff eligibility changes, shared error handling, runtime privileges and operational controls.

**AUTH-05D.4 initial verdict was blocked for activation.** Production rollout still requires the operational controls below. The runtime defaults to legacy Admin authentication. The normal Neon database and the approved migration were left unchanged. The six Admin Booking endpoints remain unmounted.

The review follows the mounted Express routes through `staffAuthRoutes.js`, `staffPersistentSessionController.js`, `staffAuthorization.js`, `staffPersistentSessionService.js` and `staffSessionRepository.js`. On the frontend it follows the Admin boundary, provider, transport, lifecycle controller, tab binding, refresh coordinator and activity/warning components. It also checks the approved migration checksum and the existing lifecycle and frontend integration guides.

## Findings

| Severity | Finding and exploitability | Scope and release disposition |
| --- | --- | --- |
| High | A privileged writer can suspend or demote an account and later restore eligibility without recording durable revocation. The guard checks current eligibility, and the transaction helper is reusable. No mounted staff lifecycle writer enforces its use. A privileged writer or operational mistake is the prerequisite. | Pre-existing operational gap for persistent Admin. Production blocker until the operator procedure, access ownership, and an enforced write boundary are approved. Disposable tests can exercise the helper. |
| Medium | The original logout flag followed the current history entry while the selector remained tab-scoped. Source review established that the two could get out of sync after an unconfirmed server logout. | Corrected in AUTH-05D.4A. One tab-scoped storage write replaces the active selector with a blocked selector record. The abandoned variant permits verified password replacement only. |
| Medium | The shared global HTTP error handler returns `err.message`. Parser and internal errors can put request fragments or implementation details into client responses. The mounted session handlers use dedicated sanitized parsers. Unsupported methods may still reach the shared parser. | Pre-existing application-wide privacy concern. Gate production on a sanitized shared-error policy and regression review. Disposable session qualification is independent. |
| Medium | Thresholds are process-local and keyed per IP. A distributed client or several replicas can multiply credential and database work. Several users behind one NAT can also share a limit. | Existing staff controls plus new refresh/activity surface. Approve shared ingress limits, proxy trust, and observability before production scale. |
| Medium | The existing authorization deadline interrupts the JavaScript flow. PostgreSQL timeouts bound persistent session statements and locks, while an in-flight query is still observed until the server or connection returns. Runtime privileges and pooler timeout behavior have only been qualified locally. | Persistent operations. Confirm deployed PostgreSQL version, TLS pooler settings, timeout behavior and least privileges before production. Row-lock privileges apply to the identity tables as well as access to the new tables. Use an approved cleanup identity for deletion if needed. |
| Medium | The approved rolling policy allows an indefinitely active family. Its older digests must remain available for detection. Anyone possessing usable credentials and capable of meeting the origin/activity requirements can keep that family active. | Policy and production capacity risk. Require shared limits, account/session revocation, explicit retention and generation-growth monitoring. Client event classification cannot prove human presence. |
| Medium | The legacy Wallet PayHere path can complete Booking payment without synchronizing Booking lifecycle state, as recorded in the earlier database foundation review. | Existing Wallet/Booking issue. Outside Admin session activation. Track separately. |
| Low | The canonical production signing key must come from approved secret storage, be independent of the general JWT secret, and be consistent across replicas. The verifier rejects missing or invalid session configuration. A deployed key rollout, rotation and emergency invalidation remain operational controls. | Both staff portals. Check configuration during production approval. |
| Low | Login and session operations expose `Retry-After` to the exact permitted Admin origin. CSV `Content-Disposition` is outside the auth CORS rule. Same-origin deployments can read it naturally, and Admin Booking routes remain unmounted. | Auth header support is qualified locally. Review cross-origin CSV header exposure only if Booking deployment requires it. |
| Low | Provisioning reports safe, stable categories for routine failures. Its connection, privilege and uncertain-commit reporting still has generic cases. | Existing CLI. Verify actual state before an operator retries an uncertain provisioning result and keep diagnostic output free of credential material. |
| Low | Browser duplication, crash restore and reopening a closed tab can recover the same browser state when no opener or navigation signal remains. Web Locks are best-effort across live documents. A wall-clock jump forward can conservatively end the local UI early. | Documented browser limits. Preserve same-tab reload and the server idle deadline. Qualify the production browser matrix separately. |

Severity describes potential effect in the identified scope. Configuration, operator-process and privileged-role findings require the stated prerequisites. Neither frontend nor backend cutover was enabled in the normal environment.

## Policy and evidence matrix

| Requirement | Evidence and boundary |
| --- | --- |
| Strict 15-minute idle timeout and no absolute lifetime | Migration contract, repository strict comparison and transaction tests. The qualification adds controlled PostgreSQL samples one microsecond before, at, and after the deadline. The PostgreSQL fixture also creates historical active sessions older than one day and extends them using the normal activity service. |
| JWT up to 15 minutes and capped at idle | Existing JWT qualification plus PostgreSQL issuance and authorization tests. A valid session near its deadline can still fail access renewal when it cannot issue a positive whole-second JWT. |
| Same-tab restore and login for new tabs | Chrome exercises reload and an independently opened tab. The tab lease and opener checks are also inspected and tested using browser capability doubles. Browser-profile restore, operating-system sleep and assistive-technology behavior require their own qualification. |
| Fresh selector per login and credentials in memory | PostgreSQL tests check distinct selectors. Chrome checks storage, cookie attributes and identity gating. Tab storage contains a non-secret selector and, during unresolved logout, its blocked state. |
| Renewal, polling, and mouse movement leave idle unchanged | Frontend timing and event tests plus SQL rotation assertions. Chrome checks mouse movement and the accepted Continue path. |
| Warning and accepted Continue | Chrome verifies the real endpoint, modal focus, Escape handling and viewport layout. Day-long timing, late responses, throttling and network failure are exercised with controlled clocks or unit adapters. |
| Server logout and independent tabs | Repository and HTTP tests verify family revocation and unrelated tab survival. Chrome uses actual independently authenticated tabs, multiple cookies and logout retry. AUTH-05D.4A adds coverage for the patched restoration gate and verified replacement. |
| Customer and Café isolation | Existing portal issuer/audience guards, dedicated auth composition, transport tests and Customer regression suites. Browser cookie isolation at deployment requires a dedicated Admin host because the host-only cookie has `Path=/`. |

## Test evidence

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Staff authorization, authentication, provisioning, migration contract and persistent-session HTTP tests | 178 | 0 | 0 |
| Disposable PostgreSQL 18.3 lifecycle and HTTP checks, excluding the parent container | 15 | 0 | 0 |
| Booking and Website Contents regression tests | 170 | 0 | 0 |
| Customer authentication and isolated Google qualification | 31 | 0 | 0 |
| Frontend tests, including mocked API and browser-capability tests | 83 | 0 | 0 |
| Chrome with the real staff router and disposable PostgreSQL | 1 | 0 | 0 |
| Chrome legacy mode with a mocked API | 1 | 0 | 0 |

The two Chrome runs used 320, 390, 768, 1024 and 1440 px viewports. Actual persistent-browser coverage includes same-tab reload, independent logins and cookies, an opener-linked tab, absent browser coordination APIs, blocked tab storage, hidden protected content until identity verification, warning focus and Escape handling, accepted Continue, delayed UI expiry, and logout retry with confirmed database revocation. Chrome menu duplication, native closed-tab or profile restore, browser history cache behavior, physical sleep and a screen-reader pass were outside these runs. The suite separately exercises some of the underlying behaviors with controlled inputs. True cross-context simultaneous reloads and shared-selector UI logout remain additional browser qualification cases.

The PostgreSQL run verified timeout and rollback, one unused refresh generation, overlapping refresh conflicts, later replay of an older generation, refresh and logout/revocation/cleanup concurrency, and unavailable session tables. The lost-COMMIT-acknowledgement check injects a synthetic failure after PostgreSQL confirms the actual commit. It verifies credential suppression and detects the committed successor through a separate query.

The production frontend build with persistent mode disabled passed and reported the bundle-size warning. Changed-file frontend lint and Git whitespace checks passed. Full frontend lint still reports nine existing errors in Promotion Management, Café UI, and the Customer home page.

### AUTH-05D.4A disposition

**Ready for operator-approved AUTH-05D.5 localhost verification.** The Chrome regression uses the real Admin router and disposable PostgreSQL. It verifies that protected content stays hidden and no restoration requests occur while logout is pending, across reload, direct Admin navigation, a public route, back and forward navigation, and history replacement. The fixture withholds the successful upstream logout response after confirming the database write. The Admin UI remains locked until a matching cookie-backed retry confirms revocation. Another independently authenticated tab remains signed in. Local sign-out survives reload and a fresh verified password login replaces the old session when the backend confirms the old cookie binding.

This phase ran 88 frontend tests, 168 staff and route tests, and 15 PostgreSQL leaf tests with zero failures or skips. The real Chrome and mocked legacy runs each covered 320, 390, 768, 1024 and 1440 px. Production activation still requires the account lifecycle procedure, shared error sanitization and deployed operational controls described above.

## Exact proposed account lifecycle procedure

This is a proposed operator transaction procedure, pending approval. Use an existing authorized operator connection and verify the environment, user UUID, current account status, staff profile and approved target role with metadata or a minimum projection. Ensure an independent verified Admin remains available before removing the last Admin's access. Execute the operation with `service.withAccountRevocation(userId, reason, callback)` using the same backend composition as the reviewed code. In the callback, use only the provided transaction client, parameterize every value, require exactly one affected target, and throw if any verification fails. Keep the callback free of non-database side effects.

| Operation | Reason | Callback mutation under the held locks |
| --- | --- | --- |
| Suspend | `account_suspended` | Set the targeted staff user's approved account status to `SUSPENDED`. |
| Soft-delete | `account_deleted` | Set `deleted_at` to database time for the exact account, with any approved lifecycle field updates in the same transaction. |
| Hard-delete, only under a separately approved deletion procedure | `account_deleted` | Delete the exact approved account. Verify foreign key consequences before executing. The staff profile/session relationships cascade according to their configured constraints. |
| Demote or change role | `role_changed` | Update the target staff profile's role reference to the independently verified role ID. For a shared role change, enumerate and lock all affected users and profiles in stable order and revoke every affected family in the same approved transaction. |
| Reactivate, undelete, or restore a role | `operator_revoked` for reactivation/undelete, `role_changed` for role restoration | Under the same locks revoke any remaining unrevoked families first, then restore only the approved eligibility fields. Preserve every historical revocation and require fresh password authentication. |

The lock order is user, staff profile and referenced role, sessions in stable ID order, and refresh rows if the operation needs them. Concurrent lifecycle and refresh both respect the parent locks. On a timeout, callback error or ambiguous commit, treat the operation as unconfirmed and verify actual status, role and live-session count with a fresh read-only connection before retrying. After a confirmed operation verify eligible status as intended and verify that the pre-operation session IDs are no longer usable. Record counts and the authorized reason without credentials or refresh digests. Keep ad hoc direct updates to eligibility and shared role definitions outside ordinary operator permissions. No privilege or trigger change is part of the procedure today.

## Proposed cleanup operating values

Retain ended history for **7 days**, subject to privacy and incident-response approval. Retain all spent digests for active families. Start with **100 rows per cleanup step every 5 minutes** and one cleanup worker. The existing service revokes idle-due rows and independently bounds refresh-row and empty-parent deletion. Load-test the worker with the deployed pool and measure progress before expanding batches.

Proposed alerts are the oldest unmarked idle session more than 15 minutes overdue, removable history more than 60 minutes beyond retention or growing for three consecutive runs, over 2,000 generations in an active family, lock latency p95 above 250 ms, and database timeout rate above 1% over 15 minutes. Track lock contention, response codes and cleanup counts with aggregate metrics. Separate normal idle revocations from refresh-reuse incidents. No automatic scheduler was enabled.

## Future operator-assisted localhost verification

Run these only after the operator approves the activation target and confirms the existing `DATABASE_URL` and signing key are the intended approved credentials. For disposable-only qualification use the existing Chrome fixture with `FITPOD_ADMIN_BROWSER_MODE=postgres` and `FITPOD_STAFF_SESSION_PG_BIN`. The manual bootstrap below uses the normal backend application routes without the unrelated Booking job startup.

Run in the backend PowerShell, with the approved existing `.env` in that directory and a certificate-verified database target.

```powershell
Set-Location 'C:/Users/Bawantha/Documents/github/fitpod-enterprise-platform/backend'
$env:NODE_ENV = 'development'
$env:ADMIN_PERSISTENT_SESSIONS_ENABLED = 'true'
$env:ADMIN_SESSION_ORIGIN = 'http://localhost:5173'
node --env-file=.env -e "require('./src/app').listen(5000, '127.0.0.1')"
```

Run in a separate frontend PowerShell. Vite binds to localhost and forwards `/api` without rewriting the browser Host. Process settings take precedence without an environment file edit.

```powershell
Set-Location 'C:/Users/Bawantha/Documents/github/fitpod-enterprise-platform/web-app'
$env:VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED = 'true'
$env:VITE_API_URL = '/api'
node --input-type=module -e "import { createServer } from 'vite'; const server = await createServer({ envDir: false, server: { host: 'localhost', port: 5173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:5000', changeOrigin: false } } } }); await server.listen(); server.printUrls();"
```

Open `http://localhost:5173/admin/login` in Chrome. The cookie still requires Secure, HttpOnly, SameSite=Strict and host-only scope. Chrome supports Secure cookies for localhost. When a target browser requires HTTPS, qualify a locally trusted HTTPS endpoint and change the configured origin to that exact HTTPS origin. Use a dedicated HTTPS Admin hostname for production. After a verification window, stop both processes and close the temporary PowerShell windows. For any rollout rollback involving issued sessions, pause Admin ingress and revoke affected families through the approved procedure before reopening a legacy login window.
