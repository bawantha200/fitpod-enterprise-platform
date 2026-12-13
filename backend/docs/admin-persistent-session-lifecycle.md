# AUTH-05D.2 Admin persistent sessions

## Enablement and transport

The Admin mode is disabled when `ADMIN_PERSISTENT_SESSIONS_ENABLED` is unset or `false`. The current Admin frontend continues to use the legacy login contract in that mode. To prepare the coordinated cutover, set `ADMIN_PERSISTENT_SESSIONS_ENABLED=true` with the exact canonical `ADMIN_SESSION_ORIGIN` (scheme, host and optional port, no trailing slash) and the existing dedicated `STAFF_JWT_SIGNING_KEY`. Invalid cutover configuration yields 503 for Admin auth. Enabled mode rejects Admin tokens without a session ID. Disabled mode rejects session-bound Admin tokens so a revoked persistent token cannot be accepted as a stateless token. Café and Customer authentication keep their existing contracts.

Use an HTTPS Admin host and preserve its public Host during same-origin reverse proxying. Configure only the trusted TLS terminator's immediate IP in `FITPOD_TRUSTED_HTTPS_PROXY_IPS`. The proxy must overwrite client-supplied forwarding headers. Credentialed cross-origin requests require the configured exact origin and a deployment that supports same-site cookies. Confirm browser behavior on the actual host layout. For local development, plain HTTP is accepted by the server only for the configured `http://localhost:<port>` origin and a loopback request to `localhost`; the cookie still has `Secure`. Use local HTTPS if the browser does not support Secure localhost cookies. Production requires HTTPS.

Cookie operations require `X-FitPod-Staff-Request: 1` and the exact trusted `Origin`. For same-origin GET status where the browser omits Origin, the server also accepts `Sec-Fetch-Site: same-origin` with the exact configured HTTPS authority (or the development localhost authority). Requests carrying any explicit nonmatching Origin are rejected. CORS varies by Origin and allows credentials only for login, refresh, status and logout. The trusted origin can read `Retry-After` on auth routes. Ordinary bearer requests, identity and activity use Fetch `credentials: "omit"` and redirect blocking. Send credentials for login, refresh, status and cookie-backed logout. Cookie and auth response headers and bodies must be excluded from proxy/APM diagnostics.

## HTTP contracts

All paths below start with `/api/admin/auth`. All responses have `Cache-Control: no-store`. `Tab` means the lowercase UUIDv4 in `X-FitPod-Tab`. The standard JSON envelope is `{ "success": true, "message": "...", "data": ... }`. Errors use the same envelope with `success: false`.

| Request | Input | Successful response |
| --- | --- | --- |
| `POST /login` | JSON `{ "email": "...", "password": "..." }`. Optional existing Tab and its cookie for authenticated replacement. | 200 with `accessToken`, `tokenType: "Bearer"`, `expiresIn` (seconds), `user: { id, userType, role }`, `tabSelector` and ISO 8601 `idleExpiresAt`. Sets the new cookie. |
| `POST /refresh` | Tab and matching refresh cookie, empty body. | 200 with the same data shape as login. Rotates the cookie. The idle deadline stays fixed. |
| `GET /session` | Tab and matching refresh cookie. | 204. Requires a current unused credential, active session and eligible staff account. |
| `GET /me` | Session-bound Admin bearer. | 200 with the existing safe identity projection. |
| `POST /activity` | Tab, matching session-bound Admin bearer, and JSON `{ "kind": "foreground" }` or `{ "kind": "continue" }`. | 200 with ISO 8601 `serverTime` and `idleExpiresAt`. |
| `POST /logout` | Empty body. Valid session-bound Admin bearer, or Tab plus matching refresh cookie. When both are supplied they must identify the same session. | 204 after confirmed revocation, with the verified tab cookie cleared. |

Send neither credentials nor client timestamps in the activity body. When supplied, an invalid or expired bearer prevents cookie-based logout on that request. Retry with the Tab and cookie alone if the bearer is expired or already revoked. A matching cookie can confirm a previously committed logout after a lost response. A 503 signifies unavailable infrastructure or an unconfirmed transaction outcome. Treat it as a retryable error, and claim revocation only on a confirmed result.

| Failure | Response |
| --- | --- |
| Wrong password, expired/invalid session or unusable cookie | 401 with `STAFF_LOGIN_INVALID`, `STAFF_SESSION_INVALID` or the existing guard's 401 code |
| Untrusted origin, missing portal header, insecure transport or ineligible staff | 403 with `STAFF_REQUEST_FORBIDDEN` or `STAFF_ACCESS_DENIED` |
| Recognized overlap, credential mismatch | 409 with `STAFF_REFRESH_CONFLICT` or `STAFF_SESSION_MISMATCH` |
| Invalid tab, duplicate matching cookies, invalid body or content type | 400 or 415. The dedicated parser emits generic messages. |
| Too many tab cookies or oversized cookie header | 431 with `STAFF_COOKIE_LIMIT` |
| Rate limiting | 429 with `Retry-After` |
| Session infrastructure failure | 503, with generic error details |

The cookie is `__Host-fitpod-admin-refresh-<tabSelector>`, set with `Secure; HttpOnly; SameSite=Strict; Path=/`, no Domain, and no expiry attributes at issuance. A clear response expires only the named tab cookie. The backend accepts up to eight Admin cookies and 4,096 Cookie header bytes. A valid replacement can reuse capacity. If abandoned cookies fill the budget and no bound session can be replaced, close and reopen the browser without session restoration, or clear the dedicated Admin origin's site cookies before signing in. Setting a smaller proxy header cap can reject requests before the app handles them.

## Transactions and revocation

PostgreSQL samples time after acquiring applicable locks. Each login creates a fresh UUIDv4 tab selector. A verified current cookie for that same staff account may revoke its previous session in the creation transaction. Password verification happens before the transaction; account eligibility and the matched password hash are rechecked under the account lock. Creation stores one 32-byte SHA-256 digest of a random 32-byte opaque credential. Only a successful transaction can produce either the refresh cookie or a session JWT. The dedicated HS256 JWT binds `sid` to the Admin audience, role and user and expires at the earlier of 15 minutes from issuance and the database idle deadline, rounded down to whole seconds. Protected requests check current eligibility, individual JWT revocation and session revocation. A request authorized before another transaction commits revocation can already be in flight.

Writes lock the user, staff profile, session and then refresh generation. Account-wide writes order multiple sessions by ID. Refresh takes an initial committed view of the bound digest, then locks and rechecks session and generation. A request that saw the digest unused but lost the lock race receives 409 with neither a token nor cookie mutation. A request that first sees an already consumed digest revokes the associated live family. Unknown credentials never revoke a family. A delayed request that first reaches PostgreSQL after the winning rotation commits is treated as replay, even if its HTTP request started earlier.

After a conflict or uncertain response, probe the cookie with `GET /session`, coordinating with the outstanding same-tab request before probing. If its successor has arrived, resume using that current cookie when needed. If rotation committed but the successor cookie was lost, require password authentication. There is no recovery path that discloses or reinstates a successor using a spent credential.

No mounted staff eligibility writer exists. Trusted staff lifecycle code should use `withAccountRevocation(userId, reason, updateAccount)` for suspension, soft deletion and demotion. The supplied callback must perform the eligibility change using the transaction client and follow the lock order. If either write fails, both roll back. Reactivation leaves old revocations intact. Physical deletion cascades through existing foreign keys. Operator-run SQL must perform revocations and eligibility updates together in the same transaction, including changes to shared role definitions. Restrict ad hoc lifecycle writes before rollout. Privileged SQL that changes eligibility and then restores it without recording revocation can make still-idle sessions usable again. Existing guard checks only see current state. A database-level solution requires separate approval.

## Operational verification and cleanup

Admin session transactions use a 750 ms lock timeout, 1.5 second statement timeout, 3 second idle-in-transaction timeout and 5 second PostgreSQL transaction timeout. The existing pool bounds checkout by 5 seconds. The guard retains its per-stage and total application deadlines. An abort prevents further authorization or commit if observed before commit begins. In-flight SQL relies on PostgreSQL timeouts rather than protocol-level cancellation. The runtime needs reads on identity/revocation tables and the privileges required for explicit row locking, plus SELECT, INSERT and UPDATE on the two session tables. Cleanup also requires DELETE on both tables. Validate the deployed role's effective privileges before activation and approve any role or grant changes separately.

`cleanup({ batchSize, retentionSeconds })` first marks due idle sessions revoked, then prunes bounded refresh rows and empty session rows using `SKIP LOCKED`. Batch size is required and capped at 500. Retention is an explicit nonnegative number of seconds. Active histories retain spent digests. No scheduler invokes cleanup. Set retention, interval, cleanup role, backlog alerts and load-tested batch size before operating it. Monitor generation counts, replay revocations, lock contention and cleanup lag without logging identifiers or credentials. Without an absolute lifetime a continually active session can persist indefinitely and accumulate refresh history. An attacker with live session credentials and the ability to submit valid activity can also extend the session. Client activity assertions do not prove genuine human presence.

Login retains five requests per IP per minute across the staff portals and four concurrent password verifications per process. Refresh and status share 30 requests per IP per minute. Activity has its own 30-per-minute limit. Identity and logout use the existing general limiter. Rate limits remain process-local. Validate shared ingress limits before scaling across replicas. The unrelated global JSON parser privacy issue and Admin CSV header behavior stay outside this auth rollout.

## AUTH-05D.3 boundary

Keep access tokens only in memory. Store only the non-secret selector per tab in `sessionStorage`, use `noopener` when opening tabs and require password authentication for new or detectably duplicated/restored contexts. Restore an existing tab by presenting its selector and browser cookie. Single-flight refresh per tab and coordinate overlapping lifecycle requests without broadcasting credentials. Browser duplication, opener cloning, crash recovery and restored session cookies can preserve both browser-side values. Browser close does not guarantee immediate revocation. The idle deadline remains the server-side backstop.

Throttle qualifying visible foreground activity and exclude mouse movement, automatic refresh, polling and identity checks. Warn 60 seconds before the server deadline. Continue Session must reach the server before expiry with a valid bearer. If activity extends the deadline just before the original JWT expires, refresh immediately afterward, because activity does not extend an already issued JWT. Clear local session state after confirmed logout and notify other UI contexts sharing the same selector without affecting independently authenticated tabs.

Exercise the exact deployed host layout, trust-proxy configuration, cookie handling, clocks, database privileges and lifecycle writer first. Deploy the coordinated frontend and backend only after approval and repeat the final AUTH-06 security review. Expect a one-time Admin password sign-in at cutover. A rollback after issuance should disable Admin ingress while the rollout is reviewed and invalidate affected sessions through the approved procedure. Admin Booking APIs remain outside the cutover and unmounted.
