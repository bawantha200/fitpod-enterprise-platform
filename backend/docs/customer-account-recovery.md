# Customer account recovery

Recovery stays disabled until an approved database deployment and a configured mail sender are both available. Login and Profile work without the proposed columns.

## Activation

1. Deploy the customer session checks to every process that accepts customer tokens. Check both the customer middleware and the current-user endpoint. Old processes cannot enforce the reset session version.
2. With production migration approval, run `backend/database/proposals/customer_password_recovery.sql` once. Verify that the identity database role can read and write the new table and update both user columns. Keep the table inaccessible to browser clients.
3. Supply `BREVO_API_KEY` through the backend secret store, a verified sender in `FITPOD_RESET_FROM`, and the trusted HTTPS website origin in `FITPOD_RESET_ORIGIN` without a trailing slash. The origin must serve the reset page and same-origin API. Disable link tracking for reset messages. Keep access logs free of request bodies, fragments and credentials.
4. Validate delivery to an authorized test mailbox before setting `FITPOD_PASSWORD_RECOVERY=true` on the production identity service. Restart the identity service to load the setting. To disable recovery, unset the flag and restart. Keep session version checks enabled.

A link expires in 15 minutes. Only one hash per customer is retained. A new request after the two-minute cooldown replaces the previous link. The password and email at issuance are bound to the link. Successful reset atomically consumes it and rotates the customer session version. Request and verification limits apply per IP per process. Use a shared limiter before horizontal scaling.

Google-only accounts are excluded. A legacy Google mapping plus a bcrypt hash is ambiguous because older Google provisioning generated random passwords. After the migration a successful password login or password-confirmed Google link establishes password ownership. Existing linked accounts without this proof must sign in with Google or confirm the existing password first. No historical users are marked automatically.

## Qualification

From `backend`, run `node test/passwordRecovery.test.cjs` for isolated HTTP checks. Run `node test/customerAccounts.postgres.cjs` with the configured isolated test database for the disposable schema test. It pins the test endpoint and branch, copies the friendship table structure without rows, uses a fake mail sink and removes its own schema. No real mailbox is contacted.

## Integrated test activation

The proposal is already applied on br-empty-thunder-aomginpm / fitpod_db. Do not reapply it.
Use process-scoped settings for the integrated test launcher only. Never put the key in web-app or a command line. Keep the shared activation flag off.

The pinned launcher reads %LOCALAPPDATA%\FitPod\recovery-test.env outside the repository. Never share or log the file.

1. Verify the sender in Brevo. Use a restricted Transactional Email key. The HTML and text templates provide a copyable address without a hyperlink to avoid click tracking. Check the delivered message for rewrites before production activation.
2. Set FITPOD_EMAIL_PROVIDER=brevo, BREVO_API_KEY, FITPOD_RESET_FROM, FITPOD_RESET_FROM_NAME, FITPOD_RESET_ORIGIN=https://localhost:5173 and FITPOD_RESET_TEST_RECIPIENT (one approved disposable customer mailbox). Keep FITPOD_PASSWORD_RECOVERY=false until ready.
3. Confirm the test mailbox, verify sender ownership and check the database privileges. For controlled qualification set FITPOD_PASSWORD_RECOVERY=true for scripts/start-customer-integration-test.cjs only. Restarting this test launcher rotates its temporary signing key and requires fresh login. Never start a second copy. The test launcher checks the origin, recipient, sender syntax and schema. Sending-only credentials cannot verify domain ownership through the management API.
4. Confirm receipt from both entry points. Open links on the machine running the trusted local website. Do not copy the fragment into support messages, logs or screenshots. Verify old-password rejection, new login, single use and loss of prior sessions in two tabs. A 202 acknowledges a request, never delivery. If a send fails after acknowledgement the server removes that hash. Investigate through Brevo transactional logs without sharing message contents.

## Recovery and rollback

On a DDL failure roll back the transaction, verify the target and inspect the catalog before retrying. After commit disable recovery on every affected runtime, restart with the flag off and retain both user columns, the table and session readers. Dropping the session version could restore revoked access. If links must be invalidated, keep redemption off for at least 15 minutes after the last issuance. For suspected data damage preserve the current branch, restore a separate branch from the pre-change point if available and compare before any separately approved repair. Never rewind unrelated customer or financial writes.

The local rehearsal uses FITPOD_LOCAL_RECOVERY_REHEARSAL=true and a disposable PostgreSQL cluster on 127.0.0.1 port 56283 with database postgres, user rehearsal and a process-scoped PGPASSWORD. Run node test/customerAccounts.postgres.cjs. Without this flag the test uses its pinned Neon fixture schema.

## Brevo test closure — 2026-12-26

Qualification used only fitpod_db on Neon test branch br-empty-thunder-aomginpm through the integrated HTTPS launcher on port 5004. The website on 5173 proxied to that backend.

- Profile sent one authenticated request without a confirmation modal. The Login page also initiated a reset. Brevo reported delivery for both messages. Both real reset submissions returned 204. Delivery events alone cannot establish inbox placement.
- The previous session and password were rejected with 401. After a fresh disposable test from Login, password login returned 200, the password-confirmed flag changed and dashboard requests succeeded. The reset row was gone and the customer session version had rotated.
- An isolated transaction verified cooldown, invalid and expired tokens, replay rejection and login after reset. All nine customer destinations passed the final desktop and mobile navigation run. The final regression run passed 53 backend and 65 frontend tests, scoped ESLint and the frontend build.
- The approved disposable customer matched the recorded fixture ID, address, creation time and profile attributes. Its only dependent row across 20 foreign keys was the profile. Both rows were removed in one guarded transaction. Post-commit checks found no remaining references. The original user's row, profile and provider records matched before and after cleanup. No original account session version had been issued by recovery.
- After cleanup the trusted local website and direct backend both rejected invalid reset input with 400 on the expected branch. Brevo returned the two earlier delivery events. No additional reset was sent. The test recipient restriction remains active. A future test needs another approved disposable account.

The closure scan checked the current workspace, 12 frontend build files and 66 local log or test-output files. No matching live Brevo key, token-bearing reset URL or generated fixture password was found. The example setting is blank and the test key is synthetic. This check did not inspect the Git index, history, external provider logs or secrets outside the scanned locations. Pattern checks cannot rule out arbitrary unknown passwords.

### Plus-address handling

The integrated launcher sets recoveryTestMailbox only for the configured test recipient when recovery is enabled. The login route preserves this address after standard validation only in customer-only mode. Password checks still apply. Without the override the shared validator may remove a plus suffix or normalize dots, while recovery compares the exact trimmed, case-folded stored address. Login could therefore select a different account or leave an alias unreachable. The test exception must not be configured in production.

Before rollout, define one email identity policy across registration, login, recovery, email changes and Google linking. Check existing addresses for collisions under that policy. Never infer two accounts are the same from mailbox routing, merge their data or link providers automatically. Require explicit ownership proof for ambiguous accounts. Keep account-scoped rate limits consistent across equivalent inputs.

### Eligibility after Google password establishment — 2026-12-26

The original Google-linked customer completed [Set Password](direct-social-integration.md#google-linked-password-establishment) on the integrated test branch. A read-only check found exactly one eligible customer with an active profile, valid bcrypt verifier and `customer_password_confirmed=true`. The configured Brevo test recipient matched the registered address. There were no pending reset records. No recovery email was requested during closure.

Profile should now offer Change Password and Forgot Password. Keep the eligibility restriction for unconfirmed Google-linked customers. Use fresh Google verification for those accounts. A provider mapping or a legacy verifier alone does not establish password ownership.

The test and production verifiers previously matched and now differ. The production account retained its baseline update timestamp and Google mapping. Test passwords and confirmation flags must never be copied into production.

### Production prerequisites

Production remains disabled. Require separate approval for any necessary production schema deployment, verify privileges and session-version enforcement on every customer runtime, and confirm the public HTTPS origin and same-origin API. Provision a production-only restricted Brevo key and verified sender outside the repository. Confirm sender authentication, tracking and log-retention controls, shared request limits and delivery monitoring. Repeat controlled end-to-end testing under production authorization. Never copy the local recipient override or local origin into production.
