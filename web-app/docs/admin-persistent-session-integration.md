# AUTH-05D.3 Admin frontend session integration

## AUTH-05E.3 shared browser mode

Persistent authentication remains disabled by default. The original tab-mode guidance below applies when the frontend flag is `true` and the protocol is unset or `tab-v1`.

| Component | Required shared-mode configuration |
| --- | --- |
| Vite | `VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, `VITE_ADMIN_PERSISTENT_SESSION_PROTOCOL=browser-v1`, `VITE_ADMIN_AUTH_API_URL=/api` |
| Backend | `ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, `ADMIN_PERSISTENT_SESSION_PROTOCOL=browser-v1`, the exact `ADMIN_SESSION_ORIGIN` and a valid dedicated `STAFF_JWT_SIGNING_KEY` |

Serve the Admin API at the portal's own origin. Cookie operations use `X-FitPod-Staff-Request: browser-v1`; authenticated family-specific operations use `X-FitPod-Session-Ref` where applicable. Bearer-only requests omit cookies. The frontend does not access the backend-issued HttpOnly cookie. It validates the browser-v1 response shape and audience, obtains a tab-local access JWT in memory, and checks identity with `/me` before it renders the protected routes. Unsupported or mismatched protocol configurations fail closed.

An enrolled browser profile can restore on reload and in independently opened Admin tabs. A different profile requires a password login. The enrollment and per-family pending or abandoned markers in `localStorage` contain only protocol version, the non-secret session reference, and marker state. A separate activity hint contains the reference and the last accepted activity timestamp. Hints from storage and BroadcastChannel cannot establish identity or extend the deadline. Peers verify the authoritative timing from the server before updating their UI.

A `401` from the current bearer locks the portal and cancels work tied to that bearer. The tab can recover only through a coordinated refresh and fresh `/me` verification for the enrolled family. Timing and peer responses cannot authorize rendering. Protected results from superseded bearers are discarded, and denied business requests are never replayed. If recovery fails, the tab remains locked or returns to password sign-in as directed by the response. Recovery does not count as activity.

The origin-wide Web Lock covers password login, refresh and cookie-backed logout, including retry. It remains held through completion of the dispatched cookie operation even after the initiating UI unmounts. UI cancellation discards stale results. The transport leaves browser-v1 cookie mutations free of a local request timeout and local abort signal so neither can prematurely release the lock. If network completion is uncertain, probe the current credential before one bounded retry. If rotation committed and the browser lost its successor, require a password. A forcibly closed renderer releases its locks and can leave uncertain server work. HTTP offers no conditional deletion for a same-name Set-Cookie response already in transit. Supported tabs coordinate application operations; externally initiated, forcibly interrupted or out-of-order operations can require reauthentication.

On logout, the initiating tab hides protected content and writes the matching pending marker before taking the cookie lock. Peer tabs ignore stale results and keep protected content hidden during unresolved logout. A failed marker write triggers locking and a verified attempt to remove matching enrollment. Without writable storage or Web Locks, automatic restoration is blocked. If all durable writes fail and the server cannot be reached, browser-wide intent cannot be guaranteed. A suspended tab rechecks the durable state when it resumes, and the server rejects the session's JWTs after confirmed revocation. A 401 alone does not confirm revocation. Local sign-out retains an abandoned marker and requires verified password authentication. A previous cookie may be replaced only under the backend's verified account binding.

The final-minute warning retains the existing UI and exact 15-minute policy. Foreground input is locally coalesced, and the server applies the shared activity throttle. A successful Continue updates peer displays only after authoritative verification. Polling, refresh, identity, mouse movement, and hidden-tab timers contribute no activity. At a locally known deadline protected content is hidden while the browser verifies current server state; a delayed peer update cannot reactivate an expired or revoked family.

### Local development

Use the standard `npm run dev` from `backend` and `web-app`. For shared Admin sessions, set `FITPOD_LOCAL_ADMIN=true` once in the ignored `backend/.env` and `web-app/.env.local` files. You can also supply the flag in the process environment for a single run. Leave backend `PORT` unset or set it to `5000`. Use the approved development database since normal backend startup includes configured Booking workers.

On Windows, run `npm run admin:setup-key` once from `backend` under the Windows account that starts development. The command stores a dedicated signing key protected by Windows DPAPI in the local user profile outside the repository. It keeps an existing key if run again. The Admin-enabled backend development command loads that key when `STAFF_JWT_SIGNING_KEY` is absent. If you use an approved secret source that injects `STAFF_JWT_SIGNING_KEY`, the injected key takes precedence. Non-Windows developers need an approved development secret source. Keep signing keys out of environment files.

Open `http://localhost:5173/admin/login`. Vite preserves the browser Host when proxying Admin auth, Admin Booking reports, and the exact `/api/pods` catalog route. Customer and Café API settings retain their existing values. Check backend health directly at `http://127.0.0.1:5000/api/health`. Mobile startup remains `npx expo start` from `customer-mobile` with its existing configuration.

Without the opt-in flag the standard commands retain their default behavior. To temporarily disable the local opt-in, confirm Admin sign-out, stop both processes and set `$env:FITPOD_LOCAL_ADMIN = 'false'` in both terminals before restarting. For independent Admin verification without schedulers, use `node --env-file=.env scripts/start-admin-local.cjs` from `backend` with an approved process-injected signing key and use the standard frontend command with the flag enabled.

### Cutover and rollback

Confirm retirement of existing tab families through their original logout flow where possible. Keep unresolved history for inactivity expiry. Coordinate frontend and backend protocol changes together, require a fresh password login, and leave the old selectors and cookies without authority in browser-v1. Rollback pauses Admin access and retires affected shared families through approved operations before reopening tab or stateless mode. The different audience preserves token isolation. Production deployment still requires the dedicated HTTPS Admin hostname and the existing account lifecycle, logging, rate-limit, and database controls.

### Disposable browser verification

Run from `web-app`. This harness provisions a loopback PostgreSQL fixture with synthetic accounts and a local Chrome profile. It exercises the actual browser-v1 backend router at the same origin. The fixture controls server session timestamps for warning and expiry checks. Actual elapsed-time verification is a separate operator step.

```powershell
$env:FITPOD_ADMIN_BROWSER_MODE = 'browser-v1'
$env:FITPOD_CHROME_BINARY = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:FITPOD_STAFF_SESSION_PG_BIN = 'C:/Program Files/PostgreSQL/18/bin'
node tests/adminSession.browser.mjs
```

Use `FITPOD_ADMIN_BROWSER_MODE=postgres` for tab-v1 and omit that setting for the mocked legacy Chrome run. The normal database is outside these fixtures.

## Prior tab-v1 integration

## Mode and transport

The frontend uses the current memory-only Admin login unless it is built with `VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED=true`. The independent backend setting is `ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, with `ADMIN_SESSION_ORIGIN` set to the exact canonical Admin origin. `VITE_ADMIN_AUTH_API_URL` takes precedence for Admin. An unset Admin setting preserves the existing fallback to `VITE_API_URL` or `VITE_API_BASE_URL`. Persistent mode requires the Admin page's own origin and the root `/api` path, so the operator should serve or reverse-proxy Admin auth there. A mode mismatch leaves protected content gated. Legacy rejects session-shaped login responses, and persistent mode requires a valid session-shaped response and an authorized `/me` request. Persistent requests never retry using the legacy contract.

The browser sends credentials on login, refresh, session status, and cookie-backed logout only. The client sends `X-FitPod-Staff-Request: 1` on these operations and on activity. It supplies `X-FitPod-Tab` only on the defined session operations and when a selector applies. Fetch blocks redirects. Identity and business requests use the current in-memory bearer and omit cookies. Booking-related binary response types and caller abort signals go through the same transport. Failed business requests are returned to callers without automatic replay.

The backend owns the Secure, HttpOnly, SameSite=Strict host-only cookie. Its `__Host-` prefix requires `Path=/`, so deploy the Admin Portal on a dedicated hostname for browser-level isolation from the Customer and Café portals. Per-tab `sessionStorage` holds the non-secret UUIDv4 selector. Logout atomically replaces the active selector with a single record containing the same selector and `logout-pending` or `abandoned` state. If a marker write fails, the client attempts to remove the active selector. Restoration requires writable storage and rejects malformed records. If storage is unavailable, a password login can still work for the life of the page. Browser-native restoration of older storage snapshots and abrupt changes to storage policy are outside the application's control. A stored selector is only a lookup hint. The server verifies both the cookie and the Admin identity before protected content appears.

## Lifecycle and UI

Initialization checks the tab selector and tab ownership. Restoration probes the current cookie, rotates it, and verifies Admin identity. An interrupted request retains the selector for retry when the failure is temporary. A conclusively expired, revoked, or invalid session clears the selector and returns to sign-in. When reverification of a previously known account fails temporarily, an operator can choose to reauthenticate with that account and let the server verify and replace the old tab binding.

The UI distinguishes initialization, restoration, signed out, authentication, authenticated access, renewal, warning, inactivity expiry, pending logout, and recoverable errors. The session model aborts stale work after unmount, logout, expiry or replacement and checks which operation owns the current session before accepting a response.

Refresh is single-flight within the session model. Web Locks add serialization where supported and prevent a second live document from taking over the same selector. A recognized refresh conflict or uncertain network/503 response gets a read-only status probe followed by at most one recovery rotation if the current browser cookie is usable. If a committed rotation's successor did not reach the browser, the spent cookie cannot be recovered. The operator must sign in.

The browser schedules access renewal up to 30 seconds early when the access JWT expires before the inactivity deadline. A JWT already capped by the inactivity deadline does not cause an automatic end-of-session rotation loop. The client derives relative time from the backend JWT issuance metadata and idle deadline and subtracts whole-second rounding conservatively. It tracks monotonic time and wall elapsed time to account for clocks that pause during suspension. Wake events and request boundaries recheck expiry. A sudden forward client clock jump can end access early. The server still enforces the exact deadline.

Trusted keyboard and pointer/click activity on the focused, visible Admin page is coalesced into at most one foreground report per 15 seconds. Mouse movement, synthetic input, visibility changes, background polling, refresh and identity checks send no activity reports. Only an accepted backend activity response advances the displayed deadline. The Session Expiring dialog appears for the final 60 seconds. Escape and backdrop input cannot dismiss it. Continue Session explicitly sends the `continue` event, and Sign Out starts server revocation. Browser activity assertions do not prove human presence.

Explicit logout immediately hides protected content and cancels pending work. A credential-free pending notification locks reachable matching contexts. Retry uses the matching cookie or an eligible in-memory bearer. Both logout states block automatic restoration. A confirmed response clears the matching record and sends a credential-free confirmation. A 401 alone leaves revocation unconfirmed. Local sign-out leaves an abandoned replacement hint and requires fresh password authentication. The server can replace the old session only when the password login and matching cookie satisfy its verification rules. The client verifies the fresh identity before rendering protected content. A document restored from the browser navigation cache checks tab state again. Inactivity expiry also hides content immediately and cancels pending requests.

## Browser limitations

An ordinary independent tab starts without a selector. The application rejects inherited opener state, blocks automatic authentication on identifiable back/forward restorations or discarded documents, and rejects concurrent ownership of an existing selector where Web Locks are available. Existing Admin navigation uses same-tab links. Use `noopener` on any future new-tab Admin links. Some browsers can duplicate or restore both a cookie and a selector after the original document has exited, without a detectable signal that distinguishes the event from reload. Browser close does not guarantee server revocation. The server instead enforces the remaining inactivity interval.

## Isolated verification

Use a disposable loopback PostgreSQL cluster and synthetic fixtures. This browser command starts its own disposable database, uses the existing backend router and PostgreSQL repositories, and serves the frontend and API from the same localhost origin. It injects the frontend build flag and the backend mode/origin into the isolated fixture. It does not use the production connection or change environment files.

```powershell
$env:FITPOD_CHROME_BINARY = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:FITPOD_STAFF_SESSION_PG_BIN = 'C:/Program Files/PostgreSQL/18/bin'
$env:FITPOD_ADMIN_BROWSER_MODE = 'postgres'
node tests/adminSession.browser.mjs
```

Run from `web-app`. Omit `FITPOD_ADMIN_BROWSER_MODE` to run the existing legacy test with fixtures. Local Chrome must support Secure cookies on `http://localhost`; other browsers may require local HTTPS. The backend checks that development HTTP is loopback-only. Both modes keep the cookie's Secure attribute.

## Coordinated cutover

1. Obtain operator approval. Confirm a dedicated HTTPS Admin origin and a same-origin API proxy that preserves the public Host and overwrites forwarded headers. Configure `FITPOD_TRUSTED_HTTPS_PROXY_IPS` only if an approved TLS terminator is used. Verify timestamps, session-table privileges, account lifecycle operations, and shared ingress rate limits. Re-run the final security review.
2. Stage the frontend with `VITE_ADMIN_PERSISTENT_SESSIONS_ENABLED=true` and `VITE_ADMIN_AUTH_API_URL=/api` using deployment configuration. Require the backend's `ADMIN_PERSISTENT_SESSIONS_ENABLED=true`, `ADMIN_SESSION_ORIGIN=https://<approved-admin-host>`, and the existing approved staff signing key. Deploy both together while Admin ingress is controlled.
3. Expect one fresh password login. Verify same-tab reload, separate tabs, cookie attributes, warning, continuation, expiry, revocation and logout at the exact deployed origin. Keep Admin Booking APIs unmounted.
4. If rollback is required after sessions have been issued, pause Admin ingress and revoke affected sessions through the approved operator process before changing modes. The backend rejects session-bound JWTs in legacy mode. Review the normal legacy issuance window before reopening access. Leave the approved schema in place.
