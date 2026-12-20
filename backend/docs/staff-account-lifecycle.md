# Staff account provisioning and sessions

## Operator provisioning

Use the CLI only after explicit approval for the target database and the requested staff account. From `backend/`, use an interactive PowerShell terminal with the approved `DATABASE_URL` already injected by the normal secret mechanism. Set the expected Neon host and database independently of the connection URL. Replace the placeholders with the approved target identifiers.

```powershell
$env:FITPOD_AUTH_DB_HOST = '<approved-host>.neon.tech'
$env:FITPOD_AUTH_DB_NAME = '<approved-database-name>'
node .\scripts\provision-staff.cjs
```

The terminal prompts for `ADMIN` or `CAFE_STAFF`, display name, email, employee code, optional phone and joined date, password, and password confirmation. Use a password manager to create an independent password of at least 15 characters and at most 72 UTF-8 bytes. Password input is hidden and excluded from readline history. The CLI rejects command-line arguments and redirected input. It displays the target, normalized account identity, and role and requires typing `CREATE` before connecting. The operator supplies credentials directly to the terminal. Keep them out of shell commands, chat, and documents.

The service uses the existing bcrypt cost of 10 and creates an active `STAFF` user and matching profile in one transaction. The selected role must already exist exactly once. The service never updates an existing user. Duplicate canonical emails, including those belonging to Customer or deleted accounts, and duplicate employee codes are handled by database uniqueness enforcement, including concurrent inserts. If either insert fails, both are rolled back. If commit confirmation is lost, verify the target state before retrying.

The repository shows the existing columns used by staff authorization and defines the canonical email unique index in a migration. The full staff table DDL and deployed schema were not verified in this phase. Before inserting, the service checks target metadata for required columns and defaults, compatible field types and lengths, and valid non-partial unique indexes on canonical user email and staff employee code. It supports optional `staff_profiles.phone` text and `staff_profiles.joined_date` date fields only when supplied and confirmed in the target. Unsupported or missing required schema fails before writes. Roles are never seeded by this CLI. Verify deployed relationships, permissions, optional column names, and operator TLS access before any approved execution. No schema change is supplied here.

## Portal session API

| Operation | Admin | Café Staff |
| --- | --- | --- |
| Current identity | `GET /api/admin/auth/me` | `GET /api/cafe/auth/me` |
| Logout | `POST /api/admin/auth/logout` | `POST /api/cafe/auth/logout` |

Send the current portal's access token in `Authorization: Bearer <staff-jwt>`. Every response from these handlers uses `Cache-Control: no-store`. Identity ignores any supplied user ID. After the guard succeeds, the repository reloads the safe projection using the verified ID and portal role while requiring an active, non-deleted staff account. A role, suspension, or deletion change visible at that read returns `403`.

Example identity response for `GET /api/admin/auth/me` with HTTP `200`.

```json
{
  "success": true,
  "message": "Staff identity retrieved",
  "data": {
    "id": "11111111-1111-4111-8111-111111111111",
    "name": "Example Operator",
    "email": "operator@example.invalid",
    "userType": "STAFF",
    "role": "ADMIN",
    "employeeCode": "EXAMPLE-01"
  }
}
```

Logout is a bodyless POST. The server writes only the SHA-256 hex digest of the authenticated serialized JWT and its verified expiry to `public.revoked_auth_sessions`. A concurrent request that passed the guard may also return success. The unique digest upsert preserves one revocation and its latest expiry. A later request, including repeated logout after the revocation becomes visible, returns `401`. Other sessions remain active. A write error returns `503` without claiming logout succeeded. A token expiring during the write is already unusable after expiry.

```json
{
  "success": true,
  "message": "Staff logout successful",
  "data": null
}
```

| Status | Response |
| --- | --- |
| `400` | A logout body was supplied. No token is revoked. |
| `401` | `STAFF_AUTH_REQUIRED` for absent credentials or `STAFF_AUTH_INVALID` for invalid, expired, revoked, or other-portal credentials. |
| `403` | `STAFF_ACCESS_DENIED` for a no-longer-eligible account or role. |
| `429` | General API rate limit. |
| `503` | `STAFF_AUTH_UNAVAILABLE` for guard dependency failures, or `STAFF_SESSION_UNAVAILABLE` for identity projection or logout write failures. |

Failures use the existing JSON envelope. Authorization and session service error codes appear in `data.code`. The generic 404 uses the constant message `Route not found`.

## AUTH-04 client contract

Use the matching [staff login endpoint](staff-login.md), then call the portal's `/auth/me` for current identity and on session restoration. Keep staff storage and the client separate from Customer sessions. Use bearer authentication on each protected request. Access tokens expire after at most 900 seconds and have no refresh path. On `401`, discard the portal session and return to its login screen. On `403`, remove restricted data and show access denied. On `503`, provide retry without treating the server as having accepted a logout. Send a bodyless logout POST and clear the portal session on `200` or when `401` confirms the credential is unusable. Keep access tokens out of URLs and diagnostic output.

Before live portal use, verify the approved Neon schema and database permissions, including the revocation table and the upsert's insert/update permissions. Validate actual role changes, current identity, revoke visibility across replicas, TLS and browser session handling. The Admin Booking backend remains unmounted.
