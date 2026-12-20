# AUTH-05E.2 Shared Admin browser sessions

## Configuration and preflight

The initial 11/11 AUTH-05D.5 checks are operator-reported evidence for the prior tab protocol. The previous verification listeners were absent from ports 5000 and 5173 at backend implementation preflight. Server shutdown provides no session revocation evidence. Keep unconfirmed families in their existing database history and let their inactivity deadlines elapse.

| Backend configuration | Admin behavior |
| --- | --- |
| `ADMIN_PERSISTENT_SESSIONS_ENABLED` unset or `false` | Legacy stateless behavior. |
| `ADMIN_PERSISTENT_SESSIONS_ENABLED=true` with `ADMIN_PERSISTENT_SESSION_PROTOCOL` unset or `tab-v1` | Existing selector-based protocol. |
| `ADMIN_PERSISTENT_SESSIONS_ENABLED=true` with `ADMIN_PERSISTENT_SESSION_PROTOCOL=browser-v1` | Shared browser protocol described here. |
| Other enabled settings, unknown protocol, missing or invalid trusted origin or signing key | Admin persistent authentication fails closed. |

Persistent modes require the exact canonical `ADMIN_SESSION_ORIGIN` and the existing independently validated `STAFF_JWT_SIGNING_KEY`. Production requires HTTPS and a dedicated Admin hostname. A planned localhost fixture can use `NODE_ENV=development` and `ADMIN_SESSION_ORIGIN=http://localhost:5173` behind the same-origin proxy, preserving the browser Host and the existing Secure cookie requirement. The backend flags alone do not make the existing tab frontend compatible.

## Shared-mode request and response contract

All routes are under `/api/admin/auth`. Browser session operations require `X-FitPod-Staff-Request: browser-v1` and the exact configured Origin. On the same-origin status GET, absent Origin is accepted only with `Sec-Fetch-Site: same-origin`, the exact configured Host, and the trusted transport. A supplied Origin must match. Shared mode rejects `X-FitPod-Tab`. `X-FitPod-Session-Ref` carries the lowercase session UUID where stated below. That header narrows a verified cookie or bearer to an expected family and has no authentication authority.

Use credentialed requests for login, refresh, status, and cookie-backed logout. Send ordinary protected requests, `/me`, activity, and bearer-only logout with credentials omitted. The exact Admin origin may read `Retry-After`. Authentication responses are no-store. Error envelopes use safe messages and, where applicable, `data.code`. Reject redirects at the frontend transport.

| Request | Input | Success |
| --- | --- | --- |
| `POST /login` | JSON `{ "email": "...", "password": "..." }`. Include the previous browser cookie and optional expected ref when replacing an enrolled family. | 200 with `accessToken`, `tokenType`, `expiresIn` in seconds, `user: { id, userType, role }`, `sessionRef`, `serverNow`, `lastActivityAt`, and `idleExpiresAt`. Sets a fresh cookie after commit. |
| `GET /session` | Shared cookie and optional expected ref. Empty body. | 200 with only `sessionRef`, `serverNow`, `lastActivityAt`, and `idleExpiresAt`. Read-only. |
| `POST /refresh` | Shared cookie and optional expected ref. Empty body. | 200 with the login response data shape and a rotated cookie after commit. Keeps the previous idle deadline. |
| `GET /me` | Shared Admin bearer. | 200 with the existing safe identity projection. |
| `POST /activity` | Shared Admin bearer, optional expected ref and JSON `{ "kind": "foreground" }` or `{ "kind": "continue" }`. | 200 with `sessionRef`, `serverNow`, `lastActivityAt`, `idleExpiresAt` and `extended`. A throttled foreground call reports `extended: false` and the unchanged deadline. |
| `POST /logout` | Empty body, mandatory expected ref, and shared cookie or eligible shared Admin bearer. If both credentials are provided they must match. | 204 after confirmed revocation. A matching cookie-backed operation may clear the cookie. Bearer-only logout and an already-replaced family's confirmation leave the browser cookie untouched. |

ISO 8601 UTC timestamps come from PostgreSQL. The envelope for JSON success remains `{ "success": true, "message": "...", "data": ... }`. A malformed protocol request can receive 400 or 403. Missing credentials or an invalid/expired session receive 401. A mismatched known session or account receives `409 STAFF_SESSION_MISMATCH`. A verified overlapping rotation receives `409 STAFF_REFRESH_CONFLICT` without new credentials or cookie headers. Rate limiting remains 429 and infrastructure failures are sanitized 503. A 401 alone provides no logout confirmation.

## Storage, authorization and concurrency

The cookie name is `__Host-fitpod-admin-browser-refresh`. Issuance uses `Secure; HttpOnly; SameSite=Strict; Path=/`, with no Domain, Max-Age or Expires attribute. Cookie headers over 4,096 bytes and malformed or duplicate shared cookie names are rejected. The browser token is `v1.` followed by a canonical base64url encoding of 32 random bytes. The stored SHA-256 digest includes a separate browser-protocol namespace. The App never accepts an old tab cookie as a shared credential. A browser can restore session cookies after restart. PostgreSQL remains authoritative for idle expiry.

Shared JWTs use the dedicated staff key, existing issuer and purpose, and audience `fitpod-admin-browser`. PostgreSQL validates the user, role, session ownership, eligibility, revocation and expiry. Individual JWT revocation still applies. Older Admin guards accept their existing audience only. The shared guard rejects both stateless and tab-mode JWTs. JWT expiry is at most 15 minutes from issuance and never beyond the applicable idle deadline.

The existing schema suffices. The session ID serves as the non-secret `sessionRef`, and `tab_selector` receives a fresh UUIDv4 for database compatibility. Cookie lookup uses the existing digest key. The refresh generation constraint and partial unique index enforce at most one unused generation, and active families keep one. Replacements consume the old family's remaining unused generation and revoke it under the same transaction. Concurrent password requests presenting that same family can replace it only once. If explicit logout wins the race, a password login still carrying its cookie receives 409. Complete cookie-backed logout confirmation before starting a fresh login. The same-account password can replace a family if a committed rotation's successor was lost and the browser still has a recognized older credential. That path issues a fresh session after password verification. Independent password requests without a shared cookie or expected ref can create separate families. The server cannot identify one browser profile in that case without browser coordination.

The transaction lock order remains user, staff profile, session and refresh generation. Rotation preserves the observed credential state before waiting for locks and checks it again while locked. A loser that saw the current credential before rotation receives 409. A later request presenting a known spent credential revokes that usable family. Under either outcome it cannot retrieve the successor. A lost commit acknowledgment produces no credentials. Atomic account-wide revocation, spent-digest retention and bounded cleanup retain their existing semantics. No cleanup job or retention policy changes are included.

Only activity moves the idle deadline. Under the session lock, database time must precede both idle and JWT expiry. Foreground requests sharing the same family are coalesced to one accepted write per 15 seconds. Continue can extend before expiry, and the new deadline is exactly 15 minutes from the accepted activity. Status, identity, and refresh leave the deadline untouched. No absolute lifetime applies.

## Required AUTH-05E.3 coordination and cutover

Use a browser-wide lock for operations that can emit `Set-Cookie`: login, rotation, and cookie-backed logout. Hold it until cookie processing finishes, then release. Compare the expected ref on outbound operations and before applying a response to UI state. A stale logout sent with a newer family's cookie returns 409 without deleting it. A request presenting a retired replacement family's cookie can confirm revocation without clearing the fixed cookie. A bearer-only response also has no cookie deletion. Follow a confirmed bearer-only logout with a matching cookie-backed confirmation if the client still needs to clear the cookie. HTTP has no conditional cookie deletion for a response already in transit. If the browser permits overlapping responses for the same cookie name, response ordering can still affect availability. Validate coordination and fail closed after uncertain operations before browser rollout. [RFC 6265, Section 4.1.1](https://www.rfc-editor.org/rfc/rfc6265.html#section-4.1.1)

The frontend owns per-family pending and abandoned logout markers, shared deadline revalidation, credential-free notifications, and memory-only JWTs. Shared logout cannot be enabled against the existing tab frontend. After a lost refresh response, read status before any retry. Require password authentication when the browser has lost its usable successor. Keep background work from submitting activity. Independent profiles retain separate cookies.

Retire tab families using the approved logout flow where possible. Keep unresolved history and let inactivity expire. Coordinate new backend and frontend config, require a fresh password login, and ignore obsolete tab credentials and selectors in shared mode. For rollback, pause Admin access and retire shared families through approved operations. Legacy and tab modes reject shared JWTs by audience. Keep Admin Booking APIs unmounted. Existing production deployment requirements for staff lifecycle writes, shared error handling, rate limits, runtime privileges, timeouts and refresh-history monitoring remain in effect.
