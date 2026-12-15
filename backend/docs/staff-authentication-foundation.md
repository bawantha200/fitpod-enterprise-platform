# Production staff authentication foundation

## Deployment configuration

Set `STAFF_JWT_SIGNING_KEY` in the backend secret store to canonical unpadded base64url encoding of at least 32 cryptographically random bytes. Inject the same key into the trusted staff issuer and verifier across backend replicas. Keep it independent of the existing general `JWT_SECRET`. Deploy through the server environment, with HTTPS in front of any future staff endpoints. Replacing the staff key invalidates existing staff tokens, so coordinate rotation across replicas.

`app.locals.staffAuthorization` receives the decoded key and the existing repository backed by the shared PostgreSQL pool. The repository reads `public.users`, `public.staff_profiles`, `public.roles`, and `public.revoked_auth_sessions` using bound queries. Confirm those tables and read permissions against the deployed database before enabling staff routes. The existing `20261206_create_revoked_auth_sessions.sql` migration defines the digest primary key and expiry column. This phase requires no new schema change.

An absent key leaves staff authorization unavailable. An invalid key leaves it unavailable and emits one value-free warning at app initialization. Customer startup and general session configuration continue in either case. With the dedicated guard invoked, missing or malformed credentials receive `401`, and a well-formed credential requiring unavailable dependencies receives `503`. This phase does not mount a staff endpoint.

The existing middleware retains its revocation, identity, and total authorization deadlines. A timeout or disconnect cannot grant access through a late database result. The shared pool has a connection timeout, and an already-running PostgreSQL statement can outlive an authorization response. No staff-specific query cancellation or server-side statement timeout is configured here.

For an approved local environment, run the following from `backend/` in PowerShell to set a process-only key without printing it or writing an environment file. The server continues to use the existing local database and customer configuration. Use the secret store for deployments.

```powershell
$env:STAFF_JWT_SIGNING_KEY = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
npm.cmd start
```

## AUTH-02 issuance contract

Verify the account credentials and the current database identity before issuing a token. Require an active, non-deleted `STAFF` account with a staff profile and the current role for the requested portal. Derive user identity and role from the database. Sign with the same configured staff key used by the verifier.

| JWT field | Required issuance value |
| --- | --- |
| Header `alg` | `HS256` |
| `iss` | `fitpod` |
| `aud` | One string, `fitpod-admin` for `ADMIN` or `fitpod-cafe` for `CAFE_STAFF` |
| `sub`, `userId` | The canonical user UUID in both claims. The existing verifier requires and binds `userId`. `sub` is an issuer convention for AUTH-02. |
| `userType` | `STAFF` |
| `role` | Current `ADMIN` or `CAFE_STAFF`, as required by the selected portal |
| `purpose` | `staff-access` |
| `jti` | A fresh unique ID per token, such as a random UUID. Use 1–128 characters from `[A-Za-z0-9_-]`. |
| `iat`, `exp` | Integer UTC epoch seconds. `exp` must be later than `iat` by at most 900 seconds. `iat` must not be in the future. |
| `nbf` | Optional integer UTC epoch seconds. Omit unless needed. A token is denied before `nbf`. |

For future logout and revocation, store the lowercase SHA-256 hex digest of the complete serialized token and its expiry in `public.revoked_auth_sessions`. The verifier checks the digest while the row is unexpired. Never store the raw token. The guard continues to check current account eligibility and role on each protected request. Login, issuance, refresh, account provisioning, identity, and logout endpoints remain outside AUTH-01.
