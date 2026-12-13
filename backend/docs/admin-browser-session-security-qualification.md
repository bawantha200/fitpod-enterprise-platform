# AUTH-05E.4 Shared Admin browser session security qualification

## Disposition

**AUTH-05E.5 functional verification passed by operator report.** The historical evidence gap is acknowledged. AUTH-05E.4C still lacks direct Chrome evidence for the post-fix authorization overlaps. Functional acceptance does not close that qualification item or approve production deployment.

The reviewed path includes Admin protocol configuration, cookie parsing, routes, JWT verification and the authorization guard, PostgreSQL session and refresh operations, the approved migration, and the frontend transport, session model, origin lock, storage, provider, route boundary, login, warning and activity components. Persistent sessions are disabled by default. The six Admin Booking endpoints were unmounted during this qualification. Phase 04B later mounted them behind the Admin guard. The outstanding qualification findings still apply.

## Findings and release gates

No Critical finding was identified. The High item below is an existing production operational gate.

| Severity | Evidence, impact and proposed correction | Localhost | Production |
| --- | --- | --- | --- |
| High | **Eligibility changes outside atomic revocation.** The guard checks current staff eligibility and the service can atomically revoke during a staff change, but the app has no mounted eligibility writer that enforces that path. An authorized writer can restore eligibility without a durable family revocation if the previous eligibility change bypassed the transaction. Enforce an approved atomic staff lifecycle write boundary and keep reactivation from clearing previous revocations. [Lifecycle helper](../src/services/staffPersistentSessionService.js#L170) · [Guard](../src/middleware/staffAuthorization.js#L43) | Existing isolated fixtures allowed. | Blocker. |
| Medium | **Protected view could be republished before reauthorization.** The original request handler at line 304 published a restoring snapshot while keeping the old bearer and verified identity on the active target. Status and activity completions could then call the signed-in publication path. The backend continued to reject the denied bearer. AUTH-05E.4A replaces the target on denial, aborts its work, and publishes protected state only for a current verified bearer. [Corrected publication](../../web-app/src/admin/models/adminBrowserSession.js#L41) · [Denial recovery](../../web-app/src/admin/models/adminBrowserSession.js#L162) · [Business requests](../../web-app/src/admin/models/adminBrowserSession.js#L338) · [Activity completion](../../web-app/src/admin/models/adminBrowserSession.js#L361) | Corrected in source. Required overlap evidence remains outstanding. | Existing gates below still apply. |
| Medium | **Fixed-cookie recovery after context destruction.** Normal cookie operations run under an origin-wide Web Lock and the browser transport leaves those dispatched requests free of an application timeout and abort signal. Context destruction releases browser locks, and HTTP cannot condition a delayed same-name Set-Cookie response on the cookie currently in the jar. A lost or late response can force fresh authentication. Backend family checks and revocation remain authoritative. Preserve bounded status-first recovery, test safe shutdown behavior on the supported browsers, and document that a stalled cookie request can temporarily stall its origin lock. Evidence is code and protocol review. Deliberate out-of-order cookie replacement after forced termination was outside the browser run. [Lock](../../web-app/src/admin/models/adminBrowserCoordination.js#L141) · [Transport](../../web-app/src/shared/services/api/portalTransport.js#L72) · [Logout](../src/services/staffPersistentSessionService.js#L141) · [Web Locks termination](https://www.w3.org/TR/web-locks/#termination) · [HTTP cookie semantics](https://www.rfc-editor.org/rfc/rfc6265.html#section-4.1.1) | Limitation for controlled use. | Qualify browser and network interruption recovery before rollout. |
| Medium | **Simultaneous durable storage and network failure.** A pending write failure triggers a best-effort verified enrollment removal and a credential-free hint to reachable peers. If both durable mutations and server revocation are unavailable, a newly opened or suspended peer may lack evidence of the local sign-out intent. Keep the initiating UI locked and the outcome unconfirmed. Require writable storage and coordination for supported browser-v1 use, maintain verified removal fallback, and confirm revocation before claiming browser-wide sign-out. The marker-write-only fallback and missing Web Locks were verified. [Storage](../../web-app/src/admin/models/adminBrowserCoordination.js#L95) · [Logout](../../web-app/src/admin/models/adminBrowserSession.js#L361) | Documented degraded case. | Browser support and operational gate. |
| Medium | **Global error reflection.** The shared handler uses internal error messages in JSON. Mounted Admin session parsers use sanitized responses, while unrelated and unsupported routes can still reach the shared handler. Parser/internal failures may disclose details. Use a reviewed shared sanitization policy. [Global handler](../src/middleware/errorMiddleware.js#L1) · [Admin parser](../src/routes/staffAuthRoutes.js#L28) | Outside the mounted session path. | Blocker. |
| Medium | **Process-local limits and peer status fan-out.** Refresh and status share a per-IP process-local budget. A group of visible tabs may collectively exceed it while observing regular accepted activity. NAT and multiple replicas also alter effective limits. Use shared ingress limits, confirm trusted client address settings, and load-test status-hint coalescing against the supported tab count. [Staff limiters](../src/routes/staffAuthRoutes.js#L39) · [Peer hints](../../web-app/src/admin/models/adminBrowserSession.js#L198) | Controlled fixture allowed. | Blocker. |
| Medium | **Deployed database privileges and timeouts remain unverified in this phase.** Local PostgreSQL passed lock and statement timeout, rollback, and session-state integrity checks. Application deadlines stop the authorization flow while PostgreSQL timeouts bound persistent SQL. Verify TLS, actual runtime row-lock privileges, pooler transaction timeout support and operational diagnostics on the approved deployment. [Transaction bounds](../src/repositories/staffSessionRepository.js#L4) · [Staff guard](../src/middleware/staffAuthorization.js#L18) | Disposable tests passed. | Blocker. |
| Medium | **Long-lived refresh history.** An indefinitely active family can accumulate spent digests. Keeping those digests is required for replay detection. Retain bounded cleanup for ended families, approve retention and monitoring, and track growth without exporting credential digests. [Refresh reuse](../src/services/staffPersistentSessionService.js#L98) · [Cleanup](../src/repositories/staffSessionRepository.js#L160) | Disposable tests passed. | Operations gate. |
| Medium | **Deployment hostname and TLS.** The shared cookie has `Path=/` and applies to the host. Origin-specific lock and storage coordination do not change cookie host scope. Use a dedicated HTTPS Admin hostname and a same-origin API proxy before production deployment. [Cookie issuance](../src/controllers/staffPersistentSessionController.js#L122) · [API origin constraint](../../web-app/src/shared/services/api/portalTransport.js#L60) | Secure-localhost Chrome fixture passed. | Blocker. |
| Low | **Browser-native restoration expectations.** Browser session cookies and enrollment may survive a browser-native restart or restore. Closing tabs provides no proof of revocation. Retain strict server idle expiry and test supported browser restore policies separately. [Browser session contract](admin-browser-session-lifecycle.md#storage-authorization-and-concurrency) | Documented. | Browser support documentation gate. |

## AUTH-05E.4A correction

- A relevant denial replaces the active target synchronously. The replacement retains the non-secret family reference, expected user ID and timing metadata. The published recovery snapshot has no user. The previous target and its verified bearer generation are cancelled.
- Password login and coordinated refresh verify the candidate with `/me`. Before publishing, the model checks that the target and enrollment still match, no pending or abandoned logout marker exists, and access and idle deadlines remain valid. Status, activity and peer hints can only affect timing. Recovery issues no activity request and replays no business operation.
- Protected requests and activity capture a particular verified bearer generation. Results and denials from obsolete generations are discarded. Session status, refresh, and identity completions also check the target. A dispatched cookie mutation keeps the Web Lock until the transport completes, even when its result is obsolete. The next eligible cookie operation samples the resulting browser state under the lock.
- The source review is the pre-fix evidence. No pre-fix failing assertion or controlled Chrome reproduction of that overlap was generated. New post-fix tests check denied-work cancellation, single-flight denial handling, obsolete JWT rejection, peer hint isolation, Continue and identity failure handling, network and coordination failures, logout and expiry during verification, and replacement-family isolation.
- Chrome uses the real backend and disposable PostgreSQL for password login, cookie refresh and identity. The harness delays identity responses during ordinary reload and a new tab restore, and injects one `503` at the fixture boundary to verify the retry view. No Booking API is mounted. Real browser restart, confirmed back-forward cache admission, physical sleep, forced renderer shutdown during cookie writes, and actual elapsed inactivity remain outside this qualification.

## AUTH-05E.4B follow-up

- Three deterministic tests exercise the corrected model with synthetic responses. Successful timing completions from an invalidated authorization generation are discarded for session status, foreground activity and Continue Session. Each test verifies the old operation is cancelled, no protected snapshot is published while the fresh identity check is pending, a different bearer is verified, and the business request is not replayed.
- Existing model checks in the same run cover failed identity and network recovery, stale protected results and obsolete bearer denials, and logout, expiry or replacement while identity verification is pending. No pre-fix executable revision was found in Git history for the untracked shared model. No historical source was reconstructed or executed.
- The Chrome checks use the existing real backend fixture and disposable local PostgreSQL. They cover held `/me` responses during ordinary restoration, an injected `/me` service failure and successful retry, and logout while a peer is restoring. They do not combine a protected-request denial with delayed timing responses. This distinction leaves an evidence gap for the requested real-browser qualification.
- The focused model suite passed 22 tests. The full frontend suite passed 110 tests, including the 22 focused tests, with zero failures or skips. The shared Chrome fixture exited successfully after checking 320, 390, 768, 1024 and 1440 px. Targeted ESLint and Git whitespace checks passed.
- No application files, migration, environment, routing or database configuration were changed. The production gates and AUTH-05E.5 approval boundary still apply.

## AUTH-05E.4C targeted Chrome evidence

- **Session-status overlap and activity overlap:** Both remain unverified in real Chrome. No new browser scenario was implemented or run. The existing harness mounts the staff authentication router, and Booking Management renders mock data. It makes no protected business request through the shared session model. The `/me` request goes through identity verification and cannot exercise the protected-request denial handler. The existing fixture also has no barrier for a successful status or activity response. A combined denial and delayed timing sequence would require a dedicated browser test fixture. [Browser fixture](../../web-app/tests/adminSession.browser.mjs#L99) · [Mock booking loader](../../web-app/src/admin/viewmodels/useBookingManagement.js#L13) · [Identity transport](../../web-app/src/admin/models/adminAuthApi.js#L84)
- **Existing controlled Chrome evidence:** AUTH-05E.4B used the actual staff backend and disposable PostgreSQL to verify that the portal stays locked while identity is pending during ordinary restoration. The fixture injected a single `/me` `503` to check the locked state and retry. It separately verified that a peer remains locked when logout begins during restoration. Those checks were not repeated. They do not establish uninterrupted hidden rendering during either requested post-denial overlap. [Failed identity and retry](../../web-app/tests/adminSession.browser.mjs#L342) · [Peer logout during restoration](../../web-app/tests/adminSession.browser.mjs#L377)
- No further historical recovery was attempted. This phase updates the report only.

## AUTH-05E.4 verification matrix

The matrix describes reviewed behavior and the checks implemented by the suites. The run results below distinguish passing tests from checks whose browser or database fixture could not start. Prior-phase results are separate evidence.

- **Authentication and authorization:** Shared JWT issuance uses `fitpod-admin-browser`. The guard selects the configured audience and validates the signature, issuer, purpose, role, user type, session and JWT expiry, individual revocation and current eligible account. The repository checks the signed user ID against the session owner. Shared, tab-v1 and stateless modes reject each other's protected credentials as applicable. Browser configuration mismatches do not fall through to another authentication flow. An expected session reference is a narrowing value. Both the isolated HTTP and normal-app route checks kept the Booking reporting endpoints inaccessible.
- **Cookies and storage:** Real Chrome and PostgreSQL exercised the named host-only, Secure, HttpOnly, Strict browser-session cookie. The HTTP suite checks issuance attributes, including absent Domain, Expires, and Max-Age, malformed and duplicate input, and post-commit credentials. PostgreSQL contains only namespaced digests for the refresh values. The shared frontend uses in-memory access JWTs. The reviewed production code sends only non-secret enrollment, marker and activity hints through storage or BroadcastChannel. The fixture checks browser storage, hidden cookie reads and diagnostic output. Cookie-free bearer requests and redirect rejection were checked using real observed request attributes and the transport adapter.
- **CSRF and HTTP:** Existing HTTP tests and code review cover exact trusted Origin, the shared custom request header, obsolete tab-header rejection, expected ref behavior, Fetch Metadata fallback, credentialed CORS only for cookie operations, no-store, parser and header limits, and sanitized auth errors. The separate global handler risk is listed above. Production APM and proxy redaction remain to be checked.
- **Rotation and database concurrency:** Disposable PostgreSQL verified one unused generation, observed overlap, later replay, older consumed generations, lost rotation and commit acknowledgement, account mismatch and password replacement, stale logout, shared activity, timeout and rollback, and account-wide revocation. No replay grace period or successor retrieval was found. In the normal Chrome run, simultaneous starts and reloads serialize rotation without unnecessary replay revocation. Unit coverage holds the lock after UI unmount while the cookie operation finishes.
- **Timing and warning:** Database fixture tests verify the strict predicate just before, at, and after the deadline, plus exact 15-minute extension, shared foreground throttling, no refresh extension, activity after extended historical lifetime, and capped JWTs. Chrome verifies warning and Continue synchronization, visible countdown flow, mouse-movement exclusion and idle expiry using controlled fixture timestamps. Unit tests cover failed Continue, stale peer hints, and authorization revalidation. Actual elapsed time and OS sleep are still operator or supported-browser qualification cases.
- **Logout and restoration:** Chrome covered pending state in both tabs and a newly opened tab, reload while pending, lost acknowledgement, idempotent cookie-backed retry, family revocation, and a separate Chrome context that remained authenticated. Service tests cover stale cookie/reference matching, bearer-only logout with no Set-Cookie, and all-family JWT rejection. Unit tests cover unmounted/password transitions, abandoned state, failed storage marker persistence, and clearing enrollment during protected data work. Pending markers and logout replies do not establish authentication.
- **Responsive and accessibility checks:** Shared login, warning, pending logout and recovery were checked at 320, 390, 768, 1024 and 1440 px. Chrome checked active warning focus, Tab movement and Escape. This is a targeted keyboard check. A screen-reader pass is outstanding.
- **Browser lifecycle limits:** Chrome automation covers independent same-profile tabs, closing a peer, separate Chrome contexts, reloads and a new tab during pending logout. Native Ctrl+T, menu duplication, recently closed tab restore, restart with and without restore, OS sleep, confirmed BFCache admission and forced process teardown during a cookie write were outside the run. A separate CDP context proves cookie and storage separation in the fixture, rather than validating the installed browser UI's profile and incognito workflows. Missing BroadcastChannel and Web Locks were exercised in browser fixtures. Missing, malformed, and unwritable storage were exercised in targeted model tests. No immediate propagation claim is made for unreachable peers or browser-native profile restoration.

## Qualification commands

Run only with fixture credentials. Regular backend suites used a loopback dummy `DATABASE_URL`, `ADMIN_PERSISTENT_SESSIONS_ENABLED=false`, and synthetic JWT and Payment values. Database integration suites used `FITPOD_STAFF_SESSION_PG_BIN` pointing to local PostgreSQL 18.3. The fixture creates an isolated data directory, verifies the loopback server identity, and removes it on completion. It never runs the approved migration.

```powershell
# From backend
node --test --test-concurrency=1 --test-reporter=spec tests/staffProvisioning.test.js tests/staffSession.test.js tests/staffLogin.test.js tests/staffAuthorizationConfig.test.js tests/staffSessionMigration.test.js tests/staffPersistentSession.test.js test/staffAuthorization.test.cjs test/staffAuthorization.security.test.cjs test/staffAuthorization.http.test.cjs
node --test --test-concurrency=1 --test-reporter=spec tests/adminBrowserSession.postgres.test.js tests/staffPersistentSession.postgres.test.js
node --test --test-reporter=spec tests/adminBookingExport.test.js tests/adminBookingCalendar.test.js tests/adminBooking.test.js tests/adminBookingPricing.test.js tests/bookingAvailability.test.js tests/bookingCreation.test.js tests/bookingDurations.test.js tests/bookingLifecycle.test.js tests/bookingHistory.test.js tests/bookingPayhere.test.js tests/bookingCancellation.test.js tests/groupBooking.test.js tests/groupWallet.test.js tests/twoRoundGroup.test.js tests/paidBookingCancellation.test.js tests/websiteContents.test.js
node --require ./test/trackBIsolation.cjs ./test/trackB.test.cjs
node --require ./test/trackBIsolation.cjs ./test/trackB42.test.cjs

# From web-app, with FITPOD_CHROME_BINARY and FITPOD_STAFF_SESSION_PG_BIN set
node --test --test-reporter=spec tests/*.test.js
$env:FITPOD_ADMIN_BROWSER_MODE = 'browser-v1'
node tests/adminSession.browser.mjs
$env:FITPOD_ADMIN_BROWSER_MODE = 'postgres'
node tests/adminSession.browser.mjs
Remove-Item Env:FITPOD_ADMIN_BROWSER_MODE
node tests/adminSession.browser.mjs
node node_modules/eslint/bin/eslint.js src/admin/models/adminAuthApi.js src/admin/models/adminBrowserCoordination.js src/admin/models/adminBrowserSession.js src/admin/viewmodels/AdminSessionProvider.jsx src/admin/views/components/AdminSessionBoundary.jsx src/admin/views/pages/AdminLoginPage.jsx src/shared/services/api/portalTransport.js tests/adminBrowserSession.test.js tests/adminSession.browser.mjs
npm.cmd run lint
$env:VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED = 'false'
npm.cmd run build
git diff --check
```

## AUTH-05E.4 baseline run results

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Staff auth, session, migration structure and HTTP security, serial rerun | 178 | 0 | 0 |
| Booking and Website regressions | 170 | 0 | 0 |
| Customer Track B and B4.2 | 31 | 0 | 0 |
| Frontend unit and integration | 100 | 0 | 0 |
| Disposable PostgreSQL, browser-v1 and tab-v1, standalone serial rerun | 23 | 0 | 0 |
| Stateless mocked Chrome, standalone rerun | 1 | 0 | 0 |
| Shared browser-v1 Chrome and disposable PostgreSQL, standalone rerun | 1 | 0 | 0 |
| Tab-v1 Chrome and disposable PostgreSQL, standalone rerun | 1 | 0 | 0 |

The earlier parallel run hit database bootstrap and Chrome connection deadlines, plus provisioning order and HTTP deadline assertions. The staff suite, both PostgreSQL suites and all three Chrome modes passed on subsequent runs. The PostgreSQL count excludes two parent test containers. Node reports 25 passed including those parents. The stateless Chrome suite uses a mocked transport. Browser-v1 and tab-v1 use real backend HTTP and disposable PostgreSQL. All three covered 320, 390, 768, 1024 and 1440 px in Chrome 158.0.8127.108.

Targeted ESLint passed. Full ESLint reports nine existing errors in Promotion Management, Café Inventory `ui.jsx` and the Customer home page. The production build passed with a JavaScript chunk size warning at 805.89 kB. `git diff --check` and the separate whitespace check for the three untracked qualification files passed.

## AUTH-05E.4A rerun results

The commands above were rerun against the correction. The frontend count includes seven new defensive tests. PostgreSQL counts exclude the two parent containers. Chrome counts are per fixture run.

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Staff authentication and HTTP security | 178 | 0 | 0 |
| Disposable PostgreSQL, browser-v1 and tab-v1 | 23 | 0 | 0 |
| Booking and Website Contents | 170 | 0 | 0 |
| Customer Track B and B4.2 | 31 | 0 | 0 |
| Frontend unit and integration | 107 | 0 | 0 |
| Chrome browser-v1, tab-v1 and legacy | 3 | 0 | 0 |

The first legacy Chrome run reached its passing assertions and exited with a shutdown timeout. A standalone rerun passed and exited normally. The frontend run reported an existing Vite WebSocket port conflict and still completed all tests. Changed-file ESLint, the production build and Git whitespace checks passed. Full lint retained the same nine unrelated errors. The build retained the 805.89 kB chunk warning.

## AUTH-05E.5 operator-confirmed functional verification

The operator reported all nine checks passed using the existing Admin account in the approved localhost setup.

| Check | Operator result |
| --- | --- |
| Admin login | PASS |
| Dashboard load | PASS |
| Page refresh | PASS |
| New-tab automatic login | PASS |
| Tab close preserves the shared session | PASS |
| 14-minute inactivity warning | PASS |
| Continue Session | PASS |
| 15-minute automatic logout | PASS |
| Logout across shared tabs | PASS |

The operator accepted the current tab-close behavior. No follow-up implementation is required for tab closure. This section records operator observations. AUTH-06 did not independently rerun those checks or perform additional security testing.

## AUTH-05E.5 original verification procedure

1. Check the approved endpoint, database and pinned Neon branch over certificate-verified TLS inside a read-only transaction. Verify the eligible Admin count, effective runtime privileges, session schema, migration hash and absence of mounted Booking routes. Retrieve neither password data nor refresh digests.
2. Use temporary process-only settings. Backend settings are `NODE_ENV=development`, `ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, `ADMIN_PERSISTENT_SESSION_PROTOCOL=browser-v1`, and `ADMIN_SESSION_ORIGIN=http://localhost:5173`. Load only the approved dedicated signing key. Run the `src/app` listener on `127.0.0.1:5000` so Booking worker startup remains untouched. Frontend settings are `VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, `VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL=browser-v1`, and `VITE_API_URL=/api`. Bind Vite to localhost with a same-origin `/api` proxy to the loopback backend and preserve the browser Host. Verify health through the proxy first.
3. Have the operator sign in directly in Chrome. Compare one same-tab reload and one independent new tab with a separate profile. Verify one shared session for the first profile and different tab JWTs without collecting JWT values.
4. Observe the final-minute warning after actual elapsed inactivity. Continue in one tab and verify the deadline moves only after the server accepts activity. Leave the session inactive for the full 15 minutes and verify both tabs lose protected access. Separately test logout from either tab and a new tab after confirmed revocation.
5. Use read-only, narrowly scoped metadata for the session reference, timestamps, refresh generation counts, revoked flag and reason. Keep secrets out of output. Sign out any remaining verification families through the app, keep unresolved sessions documented, and stop both temporary servers before clearing process-only configuration. Closing either server or browser provides no revocation confirmation.

The procedure above describes the original planned evidence. The operator report is the source for the manual outcomes. The approved migration hash remains `21fe06ce401caa1e2a8838438e25914c30f3a98fca74041d529ebad161d6a991`.
