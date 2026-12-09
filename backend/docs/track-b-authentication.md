# Track B — isolated direct customer authentication

This page records the early isolated Track B checkpoints. For the active Android and Express configuration, see [Direct social authentication](direct-social-integration.md). The legacy Google session exchange was retired from the repository.

The Express backend verifies Google ID tokens and Facebook user access tokens, resolves eligible FitPod customer identities, and issues the existing FitPod customer JWT. The isolated composition takes an explicit configuration object, provider transport, and repository. The normal app mounts the direct routes without a composition and returns `503 DIRECT_SOCIAL_AUTH_DISABLED`, including when `DIRECT_SOCIAL_AUTH_ENABLED` is set in its environment.

## Client contract

| Route | Request | Success data |
| --- | --- | --- |
| `POST /api/auth/google/nonce` | No body | `{ nonce, nonceProof }` |
| `POST /api/auth/google` | JSON `{ idToken, nonceProof }` | `{ token, user }` |
| `POST /api/auth/facebook` | JSON `{ accessToken }` | `{ token, user }` |

Responses use the FitPod `{ success, message, data }` envelope. The direct handlers set `Cache-Control: no-store`. `user` contains `id`, `name`, `email`, `userType`, and `profile`. Store the returned FitPod JWT through the existing client session logic and present it as a Bearer token. The direct routes have no backend OAuth callback or refresh endpoint and require no provider profile fields from the client.

For Google, obtain a nonce for each attempt and pass only `nonce` to the SDK. Keep `nonceProof` in memory and submit it with the signed ID token over HTTPS. The backend compares the signed nonce with the challenge associated with the separate proof. Both expire after five minutes and are consumed together once. The configured client IDs form the audience allowlist. When authorized party is supplied it must also be an allowed audience in the token, and it is required for a multi-audience token. Automatic provisioning requires `email_verified: true` and a Gmail address or a valid `hd` that matches the email domain. Third-party addresses and hosted-domain aliases require further evidence for provisioning. [Google ID token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

For Facebook, obtain a classic user access token for the configured app through Facebook Login and submit it over HTTPS. Graph verifies app identity, token validity, expiry and stable app-scoped user ID. The returned `/me` ID must match the token identity. Facebook profile email carries no verified-email evidence in this flow. Limited Login authentication tokens require a separately reviewed verification flow. [Meta Debug Token reference](https://developers.facebook.com/docs/graph-api/reference/debug_token/)

The selected adapters use SDK-managed interactive credential retrieval. FitPod accepts the resulting Google ID token and classic Facebook user access token directly. Any future redirect or authorization-code flow requires validation of state and applicable PKCE at the component that owns that flow. The in-memory guard atomically consumes the Google challenge and stores hashes of used credentials through their accepted expiry. A different instance cannot redeem a Google challenge from the issuing instance and has its own Facebook replay history. A retry after consumption requires a fresh credential and, for Google, a new challenge. Facebook SDK token caching and first-use bearer-token theft require review before activation. Store replay state atomically across processes before enabling a multi-instance flow.

## Track B.2 mobile integration

The Expo/React Native login screen accepted an explicit isolated composition for Track B.2. It reused `AuthSessionProvider.establishSession` and its revision guard. The native app stores the FitPod JWT in SecureStore. Web uses the existing localStorage path and remains outside the native SDK qualification. Password registration and the links between the login and registration screens use the existing flow.

| Provider | Isolated adapter and remaining platform requirement |
| --- | --- |
| Google | The initial adapter exercised the Universal Google Sign-In `presentExplicitSignIn({ nonce })` contract with injected SDK bindings. The active Android app uses Credential Manager and verifies the signed nonce on the FitPod backend. |
| Facebook | Track B.2 exercised the classic `LoginManager` and `AccessToken` contracts with mocks. Email permission can be declined for an existing verified mapping. The iOS Limited Login credential is a different token type and cannot enter the classic Graph flow. Track B.3 provides the Android debug SDK binding. |

[Universal Google Sign-In API](https://react-native-google-signin.github.io/docs/api) · [Android Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation) · [React Native FBSDK Next](https://github.com/thebergamo/react-native-fbsdk-next/blob/master/README.md)

Facebook onboarding requires separate approval of FitPod-controlled email ownership verification and an explicit provider-to-account binding policy. The eventual flow needs a short-lived, single-use proof bound to the verified Facebook app and subject and the email ownership check. Resolve canonical email collisions without automatic linking and use shared transactional provisioning after the existing prerequisites pass. Facebook profile email and permission grants supply no email ownership proof.

| Status | Relevant codes and outcomes |
| --- | --- |
| `400`, `413`, `415` | `INVALID_REQUEST` for invalid credentials in the request body, parser errors, or unsupported content type |
| `401` | `INVALID_PROVIDER_CREDENTIAL` or `INVALID_OR_REPLAYED_CREDENTIAL` |
| `403` | `ACCOUNT_INACTIVE` or `CUSTOMER_ACCOUNT_REQUIRED` |
| `409` | `ACCOUNT_LINKING_REQUIRED`, `ACCOUNT_EMAIL_CONFLICT`, `PROVIDER_IDENTITY_CONFLICT`, or `PROVIDER_PROVENANCE_UNVERIFIED` |
| `422` | `PROVIDER_PROFILE_INCOMPLETE` when provisioning evidence is insufficient |
| `429` | Existing Express rate limiter response |
| `503` | `DIRECT_SOCIAL_AUTH_DISABLED`, `PROVIDER_NOT_CONFIGURED`, `PROVIDER_UNAVAILABLE`, or `CUSTOMER_PROVISIONING_UNAVAILABLE` |
| `500` | `SOCIAL_AUTH_FAILED` for unexpected failures |

A proven provider mapping can resolve an existing eligible customer even when email is absent or unverified. A canonical email match requires the existing sign-in method or support. Multiple matches are a conflict. An unmapped Google identity can provision only with a provider-authoritative email, a display name, and approved persistence prerequisites. Facebook email evidence is insufficient for new customer provisioning. The isolated track has no account-linking or merge endpoint. It leaves existing profiles and business records intact. The new-customer path reuses password registration's user and profile provisioning. Existing wallet logic owns wallet creation.

## Configuration and testing

Provider config names are `DIRECT_SOCIAL_AUTH_ENABLED`, `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_IDS`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, and `FACEBOOK_GRAPH_API_VERSION`. The latter must be set to a supported version for the configured app. Session signing uses the existing `JWT_SECRET` and optional `JWT_EXPIRES_IN`, with the existing seven-day default. Production composition requires its own approval and repository and replay-store prerequisites.

Run `npm --prefix backend run test:track-b` from the workspace root. The preload clears relevant inherited settings, substitutes a fail-closed pool, blocks database and dotenv modules and application startup, and allows only explicitly registered loopback test ports. Tests send real HTTP locally, verify Google signatures with `jose` and synthetic RSA keys, and use mock JWKS, Graph, and persistence. The SQL adapter tests exercise statements and transaction handling through fake clients. Live OAuth flows, PostgreSQL behavior, and production access remain unverified.

Run `npm --prefix customer-mobile run test:track-b2` from the workspace root. The harness loads the actual login screen and session provider with mocked React Native, SDK, API, and storage bindings. It blocks network access and never imports the production API config or boots Expo. This covers mobile interaction logic and session writes in Node. Device SDK behavior, native UI, and actual SecureStore behavior require device qualification.

## Phase 2.3.1 status

Track B.3 adds Android debug SDK bindings and a mock-only Expo preview. See [Native development build and provider setup](track-b3-native-auth.md) for commands, platform prerequisites, and the shared replay proposal.

Phase 2.3.1 remains **OPEN**. This is the explicitly authorized parallel Track B implementation. The remaining production catalog and aggregate audit is paused. E1 stays complete with 0 customers with multiple wallets, 0 wallets without matching profiles, estimated root total cost 22.79, and maximum estimated plan-node rows 470.

B1, B2, B3, C1, C2, C3, E2, and E5 remain blocked. C4 and D1 remain deferred. Open findings include the 13 successful `TOPUP` payments without matching `TOPUP` ledger entries and unknown wallet-credit outcomes, absent canonical email uniqueness, unverified canonical email collisions and provider provenance, the absent revocation table, and unverified ordinary customer access, concurrent settlement, and concurrent booking. Application database TLS certificate validation and the catalog bootstrap, restricted-client, provenance, and catalog stability blockers also remain open. Sequential Phase 2.3.2 and Phase 3.0 have not started.
