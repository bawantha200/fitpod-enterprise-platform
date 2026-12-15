# FitPod direct social authentication

The normal mobile entry is `App.js`. Android uses the native Credential Manager and Meta SDK adapters from the existing module. Successful provider login uses the existing `AuthSessionProvider`, SecureStore key, and customer navigation. The profile's linking screen requires a current customer session, the account password, and a valid provider credential. Signing in with a matching email alone cannot link accounts. Historical provider rows without direct provenance require separate review. A customer with a password can link a Facebook account from Profile after signing in. Direct Facebook onboarding still requires a separately configured email ownership mechanism. Google-first users with no known FitPod password need a separate reauthentication method before linking another provider. Forgot Password remains the existing mobile placeholder.

The legacy Better Auth service, mobile client, and Google session-exchange route have been retired from the active repository. Logout revokes the FitPod JWT and clears the existing session storage. Historical Better Auth database objects and mappings remain in place. The original mapping migration remains in `backend/database/migrations`, and the retired service's schema SQL is preserved for reference in `backend/database/history`.

New customers receive a zero-balance wallet in the same transaction as their account and profile. The mobile booking, wallet, and payment requests use the same stored FitPod session as sign-in.

## Android release

Supply `EXPO_PUBLIC_FACEBOOK_APP_ID`, `EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN`, and the existing HTTPS `EXPO_PUBLIC_API_URL` in the Android release build environment. Keep the existing release signer and register its Meta key hash for `com.fitpod.customer` and `com.fitpod.customer.MainActivity`. If Google sign-in is configured, retain its Web client ID and Android signing registration. Set the Meta app to Live with the permissions required for the intended audience. The backend uses the matching App ID, server-only App Secret and pinned Graph API version. [Meta Android login setup](https://developers.facebook.com/documentation/facebook-login/android) · [EAS build environments](https://docs.expo.dev/eas/environment-variables/usage/)

Use the hosted FitPod HTTPS API with the auth schema and direct social feature flag enabled after the approved rollout. When HTTPS terminates at a reverse proxy, supply the immediate proxy IPs in `FITPOD_TRUSTED_HTTPS_PROXY_IPS`. Keep the Express origin private and configure the proxy to overwrite forwarded headers. Facebook token exchange and linking require HTTPS. A new Facebook user can use standard FitPod registration, then link Facebook from Profile with the FitPod password. A returning linked customer uses **Continue with Facebook**.

## Android development

Use the normal local ARM64 development APK and start Metro with `EXPO_NO_DOTENV=1`, `EXPO_OFFLINE=1`, `EXPO_NO_TELEMETRY=1`, `EXPO_PUBLIC_API_URL=http://127.0.0.1:5001/api`, and `expo start --dev-client --localhost --port 8096`. Keep `FITPOD_ISOLATED_ENTRY` unset for the normal app. The isolated tools own their separate entry points and ports. On the selected USB phone, map ports with `adb -s <device> reverse --no-rebind tcp:8096 tcp:8096` and `adb -s <device> reverse --no-rebind tcp:5001 tcp:5001`. Verify the existing installation signer before an approved update. The integration uses package `com.fitpod.customer` and SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` for the debug certificate. The local development APK intentionally uses Metro for JavaScript.

Start the actual Express API with `NODE_ENV=development` and `node backend/scripts/start-android-dev.cjs` from a shell with credentials for an approved development Neon endpoint. Set `FITPOD_ANDROID_DEV_DB_HOST`, `FITPOD_ANDROID_DEV_DB_NAME`, `DATABASE_URL`, and a dedicated `JWT_SECRET` that differs from production. Supply provider server settings explicitly. The launcher listens on loopback only and skips the scheduled booking job. It rejects the known production endpoint and requires the development authentication schema before listening. Leave `DIRECT_SOCIAL_AUTH_ENABLED=false` until the environment has been reviewed.

For the separately authorized production-database phone check, run the same launcher with `--production-auth-only` after migration and recovery verification. It accepts only the named FitPod production pooler and database, listens on `127.0.0.1:5001`, generates a separate JWT signing key for that process, and accepts password and Google authentication routes and the dashboard health check. Booking, payment, wallet, and friend routes are outside this local mode. Restarting the app can restore a saved session while the backend process stays running. Restarting the backend invalidates those local sessions. Google claim classifications are logged without credentials, subject IDs, or email values.

Google public configuration uses `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` for the Credential Manager server client ID, the same Web audience in backend `GOOGLE_CLIENT_ID`, and its paired Android client in backend `GOOGLE_ANDROID_CLIENT_ID`. Both clients must be in the same approved provider project. The Android OAuth client uses the package and signing certificate above. No OAuth Web client secret is required for ID-token verification.

## Track B.5 Facebook developer-account test

1. In the Meta development app, confirm the designated tester has accepted their role and the Android registration lists `com.fitpod.customer`, `com.fitpod.customer.MainActivity`, and the development key hash `Xo8WBi6jzSxKDVR4drqm84yr9iU=`. Use classic Android Facebook Login. The backend verifies the App ID, token expiry, data access expiry, and Graph profile subject using the configured `FACEBOOK_GRAPH_API_VERSION`. The native SDK uses the `fb<APP_ID>` callback or the SDK’s package-specific fallback. [Meta Android quickstart](https://developers.facebook.com/documentation/facebook-login/android)
2. From the repository root, build a debug APK with the existing `customer-mobile/android/app/debug.keystore`. If the local Android directory is missing, run `npx --no-install expo prebuild --platform android --no-install` from `customer-mobile` and put the original signing keystore back at `android/app/debug.keystore` before building. Gradle reads the two public mobile values through project properties and packages them as debug manifest resources. Metro does not need either value for Facebook.

   ```powershell
   $env:ORG_GRADLE_PROJECT_fitpodTrackBFacebookAppId = node --env-file=customer-mobile/.env -p process.env.EXPO_PUBLIC_FACEBOOK_APP_ID
   $env:ORG_GRADLE_PROJECT_fitpodTrackBFacebookClientToken = node --env-file=customer-mobile/.env -p process.env.EXPO_PUBLIC_FACEBOOK_CLIENT_TOKEN
   Push-Location customer-mobile/android
   try {
     .\gradlew.bat :app:assembleDebug -PfitpodTrackBAllowProviderAuth=true -PreactNativeArchitectures=arm64-v8a
   } finally {
     Pop-Location
     Remove-Item Env:ORG_GRADLE_PROJECT_fitpodTrackBFacebookAppId, Env:ORG_GRADLE_PROJECT_fitpodTrackBFacebookClientToken
   }
   ```

   Use the target device’s ABI if it differs from ARM64. Compare `apksigner verify --print-certs` for the existing and new APKs before upgrading. The expected SHA-256 is `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`. Verify the new APK’s package is `com.fitpod.customer` using `aapt dump badging`. Open the APK from the device’s file manager and choose the in-place update to preserve application data. If the signer differs, keep the existing installation.
3. In `backend/.env`, set `TEST_DATABASE_URL` to the approved nonproduction Neon connection string and `TEST_DATABASE_NEON_BRANCH_ID` to that branch’s ID from the Neon Console. Keep `DATABASE_URL` as the primary reference. Run `node --env-file=backend/.env backend/scripts/start-android-dev.cjs --verify-test-db` from the repository root to check the test database identity, certificate-verified PostgreSQL TLS, and auth columns in a read-only transaction. The preflight starts no listener. For the HTTPS API, use a dedicated `JWT_SECRET` of at least 32 bytes. Supply `FACEBOOK_APP_ID`, backend-only `FACEBOOK_APP_SECRET`, and `FACEBOOK_GRAPH_API_VERSION` from the Meta development app. Set `NODE_ENV=development` and `DIRECT_SOCIAL_AUTH_ENABLED=true`. Set `FITPOD_ANDROID_DEV_BIND_HOST` to the machine’s private LAN IPv4 and set `FITPOD_ANDROID_DEV_TLS_CERT_FILE` and `FITPOD_ANDROID_DEV_TLS_KEY_FILE` to the full-chain PEM and private key PEM. The certificate must chain to a CA in Android’s system trust store and be valid for the API hostname. On the phone’s network, resolve that hostname to the chosen LAN IPv4 and allow TCP port 5001 from the test device.

   ```powershell
   node --env-file=backend/.env backend/scripts/start-android-dev.cjs
   ```

   Shell settings take precedence over the env file. The HTTPS launcher authenticates using only `TEST_DATABASE_URL` and stops before listening if preflight fails. On the phone, open `https://<development-api-hostname>:5001/` and verify the FitPod API responds without certificate errors. A development endpoint already serving the real FitPod app over trusted HTTPS can also be used.
4. From `customer-mobile`, start Metro for the normal app. Open the LAN development server in the upgraded FitPod APK.

   ```powershell
   Remove-Item Env:FITPOD_ISOLATED_ENTRY, Env:EXPO_NO_DOTENV -ErrorAction SilentlyContinue
   $env:EXPO_PUBLIC_API_URL = 'https://<development-api-hostname>:5001/api'
   $env:EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN = 'false'
   npx --no-install expo start --dev-client --lan --port 8096
   ```

5. On the original Login screen, tap **Continue with Facebook**, cancel the provider dialog, and verify the app remains signed out. Try again with the unlinked Meta test account. A matching FitPod email should prompt you to sign in with the existing method. If you have a second approved tester with a new or missing email, verify that account reaches the Facebook onboarding restriction. The API limits authentication requests to five per minute per IP. Wait a minute if it returns HTTP 429.
6. Sign in with the disposable FitPod customer’s password. Open **Profile → Link Google or Facebook**, enter the current FitPod password, and select **Link Facebook**. Complete the Meta dialog. Log out, then sign in via **Continue with Facebook** and verify it opens the same customer profile. If Meta offers the choice, decline email permission and confirm sign-in still works after linking. Relaunch the app to check session restoration, then log out to check session removal. Use development data for wallet, booking and payment checks.

Even a verified Facebook token that later hits a linking conflict or onboarding restriction inserts a token digest into `direct_social_consumed_credentials` and may purge expired replay rows. The replay SQL only deletes Google challenges on Google requests. Explicit linking also inserts a `user_auth_providers` row and records its `direct_issuer` in the same transaction. Facebook sign-in never provisions a user, profile, or wallet. Logout writes to `revoked_auth_sessions`. Production testing needs separate approval for these writes and an approved HTTPS path.

### Private Cloudflare Tunnel for the Android test device

Use a dedicated, remotely managed Cloudflare Tunnel with a private CIDR route. It carries TLS through to the FitPod development launcher. The launcher still applies FitPod's password, provider verification, customer JWT and account-linking checks. This mode serves auth only. Use the normal development API for wallet, booking and payment testing.

1. Run the read-only `--verify-test-db` check above. In Neon Console, compare the test branch ID and compute endpoint with the preflight target, and confirm the branch is outside the production and protected recovery set. Verify that the existing recovery checkpoint is available and belongs to the exact test branch. Record its source branch ID and restore timestamp or fork LSN. [Neon branch management](https://neon.com/docs/manage/branches)
2. Use the dedicated hostname `fitpod-auth-test.duckdns.org` with the private origin `192.168.243.34`. Restrict direct access from other hosts with the host firewall or an isolated interface. The local issuer uses the portable Windows `lego` client and performs Let's Encrypt DNS-01 through the Duck DNS TXT record API. [lego Windows releases](https://github.com/go-acme/lego/releases) · [DNS-01 validation](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) · [Duck DNS provider](https://go-acme.github.io/lego/dns/duckdns/)

   After reviewing and accepting the current Let's Encrypt Subscriber Agreement, run this command in your local PowerShell from the repository root. Enter your account email and paste the Duck DNS token only into the hidden prompt. The script keeps the token in the issuing process environment for the ACME call and suppresses raw provider output. [Let's Encrypt Subscriber Agreement](https://letsencrypt.org/repository/#lets-encrypt-subscriber-agreement)

   ```powershell
   .\backend\scripts\issue-android-dev-certificate.ps1 -AgreeToLetsEncryptTerms
   ```

   The launcher reads the bundled `.crt` and matching `.key` from `%LOCALAPPDATA%\FitPod\acme\certificates` through its tunnel-only settings. The issuance script runs `node --env-file=backend/.env backend/scripts/start-android-dev.cjs --verify-tunnel-tls` to verify the key, SAN, dates, and public chain using a temporary loopback TLS handshake. Confirm the CA root is in the phone's Android system trust store. Cloudflare carries TLS to the FitPod origin, so the phone validates the certificate served by FitPod. [Let's Encrypt certificate compatibility](https://letsencrypt.org/docs/certificate-compatibility/)
3. In **Cloudflare Dashboard → Zero Trust → Team & Resources → Devices → Device profiles → Management**, open **Device enrollment permissions → Manage**. Permit the tester's exact identity using your organization's configured login method. On the authorized phone, enroll the Cloudflare One Agent in your team and approve installation of its VPN profile. In **Team & Resources → Devices**, open that phone's entry and record its physical **Device ID**, which the Gateway rule uses. Under **Device profiles → General profiles**, select **Traffic and DNS** and use **Split Tunnels → Include** to route only the origin IPv4 `/32` for the test profile. Metro stays on its current development connection. [Device enrollment](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/device-enrollment/) · [Android enrollment](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/manual-deployment/#ios-android-and-chromeos) · [Split Tunnels](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/configure/route-traffic/split-tunnels/)
4. Under **Zero Trust → Traffic controls → Firewall policies → Network**, add an **Allow** rule for the origin IPv4, TCP, destination port **5001**, the tester's exact email, and the phone's physical Device ID. Combine the conditions with **AND**. Directly below it, add a **Block** rule matching the origin IPv4 across all protocols and ports. Place both rules above broader matches. In the **DNS** tab, add an **Override** policy with **Hostname is** `fitpod-auth-test.duckdns.org` **AND Device ID is** the enrolled phone's physical ID. Set the override destination to `192.168.243.34`. If Gateway inspects HTTPS, use a narrowly scoped **Do Not Inspect** HTTP rule for the test destination so the phone validates the origin certificate. The Network rules still govern access. [Network policies](https://developers.cloudflare.com/cloudflare-one/traffic-controls/network-policies/) · [Device attributes](https://developers.cloudflare.com/cloudflare-one/traffic-controls/device-attributes/) · [Gateway DNS Override](https://developers.cloudflare.com/cloudflare-one/traffic-controls/dns-policies/#override)
5. In **Cloudflare Dashboard → Networking → Tunnels**, create a dedicated remotely managed Cloudflared tunnel. In **Networking → Routes → Create route → Tunnel CIDR**, enter the origin IPv4 as a `/32` and select that tunnel. Use private CIDR routing exclusively. Save the connector token in `%USERPROFILE%\.cloudflared\fitpod-auth-test.token` with access restricted to your user account. Keep the connector stopped during configuration. [Create a privately routed tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) · [Tunnel token handling](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/remote-tunnel-permissions/)
6. After verifying the above prerequisites, start the restricted origin from the repository root. Supply the test database and TLS settings in your dedicated PowerShell environment.

   ```powershell
   $env:NODE_ENV = 'development'
   node --env-file=backend/.env backend/scripts/start-android-dev.cjs --tunnel-auth-only
   ```

   With Cloudflared still stopped, verify the origin's chain and hostname from Windows using its normal trust store. Verify that the host firewall or isolated interface denies direct LAN access from other devices. Once the certificate, phone trust store, device policies, and database recovery evidence are verified, run the connector in a second PowerShell session.

   ```powershell
   $fitpodName = 'fitpod-auth-test.duckdns.org'
   curl.exe --noproxy "*" --fail --resolve "${fitpodName}:5001:192.168.243.34" "https://${fitpodName}:5001/"
   ```

   ```powershell
   cloudflared tunnel run --token-file "$env:USERPROFILE\.cloudflared\fitpod-auth-test.token"
   ```

7. Check `https://fitpod-auth-test.duckdns.org:5001/` on the enrolled phone with certificate verification active. Verify denial from an unenrolled device and from a different enrolled Device ID, and verify that the endpoint is unreachable with Cloudflare One disconnected, including on the Windows host's LAN. On the authorized phone, `/api/auth/me` without a FitPod JWT should return `401`, and `/api/health` and `/api/bookings` should return `403`. Then set these values in `customer-mobile/.env` and restart the existing Metro development client. The API URL is JavaScript configuration, so this step uses the installed Facebook-capable APK.

   ```dotenv
   EXPO_PUBLIC_API_URL=https://fitpod-auth-test.duckdns.org:5001/api
   EXPO_PUBLIC_ALLOW_INSECURE_DEV_LAN=false
   ```

   Start Metro from `customer-mobile` with `npx --no-install expo start --dev-client --lan --port 8096`. Clear any shell overrides for the API URL or Expo dotenv settings first so Metro reads the updated file.

8. Open the normal FitPod Login screen. Cancel the first Facebook prompt and confirm the app remains signed out. With the approved test customer, use the existing password sign-in and **Profile → Link Google or Facebook → Link Facebook** if the Meta identity is still unlinked. Sign out, use **Continue with Facebook**, and verify that the same test customer opens and the session survives a relaunch. Check Google from the same session environment. Use the normal development API for tests beyond authentication.

## Database rollout and recovery

Run `backend/scripts/auth-schema-preflight.cjs` with `DATABASE_URL`, `FITPOD_AUTH_DB_HOST`, and `FITPOD_AUTH_DB_NAME` set only after identifying the branch in Neon. It validates the client TLS socket and starts a read-only transaction with short timeouts. The production check confirmed existing provider uniqueness and foreign keys, one customer profile per user, and zero canonical-email collision groups at the time of inspection. The revocation table, direct issuer column, replay tables, and canonical unique index were absent. A collision-free read is evidence for planning, and concurrent validation is still required. The pooler-to-database SSL flag is separate from the verified application-to-pooler TLS socket. [node-postgres TLS configuration](https://node-postgres.com/features/ssl)

Before writes, verify the selected recovery point against the exact branch, rehearse on a restored or isolated branch, check role privileges and current lock activity, and compare the existing schema to the approved SQL. Run the existing revocation migration and `20261209_direct_social_runtime.sql` first. They add the revocation/replay tables and nullable provenance without rewriting historical mappings. The column change briefly requires an exclusive table lock, and the migration has a short lock timeout. Execute `20261209_users_fitpod_canonical_email_unique.sql` separately, outside a transaction, using the direct Neon endpoint and a client that stops on errors. The concurrent index can fail if a duplicate appears between inspection and execution. Check index validity before allowing new social provisioning. An invalid index from a failed concurrent build needs a reviewed `DROP INDEX CONCURRENTLY` before retry. The global index includes soft-deleted accounts to avoid reusing an email tied to a historical identity.

The PostgreSQL rehearsal can use a disposable database named `fitpod_auth_fixture` on loopback port `54419`. Set `FITPOD_AUTH_FIXTURE_URL` to that isolated database and run `node --test backend/test/directSocialPostgres.test.cjs` with no production credentials. It applies the migration files to a synthetic baseline and uses two independent pools for the concurrent nonce redemption check.

`backend/scripts/apply-auth-migrations.cjs` defaults to a read-only check of the production and recovery endpoints. Supply Console metadata in `FITPOD_PRODUCTION_BRANCH_ID`, `FITPOD_RECOVERY_BRANCH_ID`, `FITPOD_RECOVERY_PARENT_ID`, `FITPOD_RECOVERY_NAME`, `FITPOD_RECOVERY_HOST`, `FITPOD_RECOVERY_CREATED_AT`, and `FITPOD_RECOVERY_NO_EXPIRY=true`. Supply either `FITPOD_RECOVERY_FORK_TIMESTAMP` or `FITPOD_RECOVERY_PARENT_LSN`. With an LSN, the runner checks both WAL positions and compares public schema and bounded row fingerprints. It treats the branch creation time and the fork point as separate evidence. It validates both TLS connections and the database role. The production connection comes from local `DATABASE_URL`. Set `FITPOD_RECOVERY_DATABASE_URL` locally only if the backup branch uses a different password. Use `--apply` after recovery verification and SQL review. The runner holds a migration advisory lock and stops on the first SQL failure. Each successfully completed additive operation remains in place if a later operation stops.

If rollout must be reversed, disable `DIRECT_SOCIAL_AUTH_ENABLED` and revert app deployment first. Keep the additive schema and any established mappings on rollback. Preserve revocation rows and replay state if sessions can still be used. Restore in place only as a separately reviewed recovery operation since it rewinds unrelated business transactions. Prefer inspecting the verified restore point in a separate branch. [Neon branch restore](https://neon.com/docs/postgres/backup-restore/branch-restore)
