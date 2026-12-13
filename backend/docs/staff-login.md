# Staff login and access tokens

## Endpoints

| Method and path | Required current database role | Token audience |
| --- | --- | --- |
| `POST /api/admin/auth/login` | `ADMIN` | `fitpod-admin` |
| `POST /api/cafe/auth/login` | `CAFE_STAFF` | `fitpod-cafe` |

Use HTTPS and send `Content-Type: application/json` with exactly `email` and `password`. Email uses the existing email validator and normalization. Passwords are used as submitted and limited to 1–72 UTF-8 bytes to prevent silent bcrypt truncation. The endpoint chooses the required role and audience. The request body limit is 4 KiB and compressed bodies are rejected.

```json
{
  "email": "staff@example.invalid",
  "password": "<submitted-password>"
}
```

HTTP `200` returns `Cache-Control: no-store` and the following envelope. The access token value below is illustrative.

```json
{
  "success": true,
  "message": "Staff login successful",
  "data": {
    "accessToken": "<staff-jwt>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "user": {
      "id": "11111111-1111-4111-8111-111111111111",
      "userType": "STAFF",
      "role": "ADMIN"
    }
  }
}
```

| Status | Response |
| --- | --- |
| `400` | Standard validation error with field messages, or a generic invalid JSON error for malformed JSON. Unsupported field names and submitted values are omitted. |
| `401` | `Invalid staff credentials` with `data.code: STAFF_LOGIN_INVALID` for incorrect password, unknown account, inactive or deleted account, wrong portal or user type, or missing profile or role. |
| `413` | `Request body is too large`. |
| `415` | JSON media type or encoding error. |
| `429` | `STAFF_LOGIN_RATE_LIMITED` with `Retry-After` when the shared IP quota is exhausted. |
| `503` | `STAFF_LOGIN_UNAVAILABLE` when staff signing configuration is unavailable, an authentication dependency fails, or the process-wide login capacity is reached. |

Handled login responses use `Cache-Control: no-store`. The two routes share an in-memory limit of five requests per IP per minute and one process-wide cap of four concurrent credential checks. The limiter runs before parsing and credential lookup. A missing or unusable credential row still triggers a dummy bcrypt comparison. Error and timing behavior can vary with infrastructure health and stored bcrypt costs. On multiple replicas, apply a shared limit at the trusted ingress and verify proxy/IP configuration before deployment. Use HTTPS at that ingress.

## Tokens and authorization

Tokens use `HS256` with the AUTH-01 `STAFF_JWT_SIGNING_KEY`, a separate canonical unpadded base64url encoding of at least 32 random bytes. The issuer signs `iss: fitpod`, `purpose: staff-access`, the endpoint audience, `userType: STAFF`, the verified portal role, the canonical user UUID as both `sub` and `userId`, a fresh UUID `jti`, and integer epoch-second `iat` and `exp` values 900 seconds apart. The endpoint requires the account to be active and non-deleted with a matching staff profile and role. It checks eligibility again after bcrypt verification and before signing. See [AUTH-01 setup](staff-authentication-foundation.md).

Send the token as `Authorization: Bearer <staff-jwt>` to the matching guard. `requireAdminAuth` and `requireCafeStaffAuth` verify the token, check its revocation digest, and reload the current account and role on each protected request. The general Customer signing key and sessions remain separate. Client-facing identity and logout still need their own portal routes. Future logout should revoke the SHA-256 digest of the complete staff token until its expiry in the existing revocation table. No refresh token or account registration is issued by these endpoints.

Deployment verification still requires confirming the staff tables and canonical email index, account hashes and roles, revocation schema, ingress rate limits, and TLS. Verify real SQL, account state transitions, and the eventual browser session in an approved isolated environment before enabling the Admin Booking mount.
