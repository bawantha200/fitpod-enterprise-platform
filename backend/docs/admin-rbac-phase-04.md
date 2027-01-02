# Administrator Accounts architecture and read-only increment

Administrator Accounts is separate from operational Staff management. The
Phase 02 catalogues retain 56 Super Admin and 11 System Admin grants. The
new directory requires a verified Admin session with an explicit
`SUPER_ADMIN` role and effective `admin.portal.access`,
`admin.portal.full_access`, and `admin.admin_membership.manage` grants.
Audit history additionally requires `admin.audit_logs.read`.

## Read-only API

All responses are marked `Cache-Control: no-store`. Pages contain up to 20
records and include `page` and `hasNext`. Account reads include only active
protected role definitions with a matching profile and role assignment.
Account status itself can be Active, Suspended, or Deactivated.

| GET endpoint | Filters and projection |
| --- | --- |
| `/api/admin/administrator-accounts` | `page`, literal case-insensitive `search` over name, email and employee code, exact `role`, exact `status`. Returns ID, name, email, employee code, protected role and status. |
| `/api/admin/administrator-accounts/:id` | The same allowlist plus creation and last-update timestamps. |
| `/api/admin/administrator-accounts/:id/audit` | `page` and optional exact `action`. Returns actor ID, action, timestamp and correlation ID. |

## Qualification audit permissions

Qualification uses `fitpod_db` on `br-late-frost-aowmpi1h`. Existing
`fitpod_shared_runtime` grants cover the directory and detail projections.
The runtime reads audit history through the view and has no SELECT grant on
`staff_management_audit`.

The approved SQL below committed on qualification on 2026-12-30 under
`neondb_owner`. The verified pre-apply recovery point was
`2026-12-30T03:36:36.350Z` at WAL `0/7AA9988`, within the six-hour Neon
restore window at the time of application. The installed view has a security
barrier and grants only SELECT to `fitpod_shared_runtime`, without a grant
option. The restricted runtime read succeeded over verified TLS. The
base-table and column ACLs were unchanged.

```sql
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'fitpod_db'
     OR current_setting('neon.branch_id', true) IS DISTINCT FROM 'br-late-frost-aowmpi1h' THEN
    RAISE EXCEPTION 'Wrong qualification database or branch';
  END IF;
END
$guard$;

CREATE VIEW public.fitpod_administrator_audit_read WITH (security_barrier = true) AS
SELECT a.actor_id, a.target_id, a.action, a.occurred_at, a.correlation_id
FROM public.staff_management_audit a
WHERE a.action IN ('admin.phase02.cutover', 'admin.operator_bootstrap', 'admin.role_changed')
  AND EXISTS (
    SELECT FROM public.users u
    JOIN public.staff_profiles sp ON sp.user_id = u.id
    JOIN public.roles r ON r.id = sp.role_id
    JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id AND sr.role_id = r.id
    WHERE u.id = a.target_id AND u.user_type = 'STAFF' AND u.deleted_at IS NULL
      AND r.name = r.code AND r.code IN ('SUPER_ADMIN', 'SYSTEM_ADMIN')
      AND r.is_system AND r.is_active
  );
REVOKE ALL ON public.fitpod_administrator_audit_read FROM PUBLIC;
GRANT SELECT ON public.fitpod_administrator_audit_read TO fitpod_shared_runtime;
COMMIT;
```

Rollback on the same verified target is `DROP VIEW public.fitpod_administrator_audit_read;`
inside a transaction using the same branch/database guard. Dropping the view
also removes its grant. Existing audit records and table privileges are unchanged.

The view exposes only `admin.phase02.cutover`, `admin.operator_bootstrap`, and
`admin.role_changed`. Visibility depends on the target's current protected
role assignment. The view excludes operational Staff events and raw audit
payloads. All original audit records remain in the base table. Future lifecycle
events and durable historical visibility require a separately reviewed extension.

Live qualification verified HTTP 200 for eligible Super Admin directory, detail,
and audit history reads. The browser rendered the historical audit event.
System Admin was denied the protected detail page and received HTTP 403 from
all three endpoints. Intermittent authorization deadline responses were
observed before successful retries. Their root cause remains unconfirmed.

## Approved policy for later increments

- Sensitive Super Admin lifecycle operations require dual approval. A separately
  reviewed and audited operator bootstrap remains available when there are
  insufficient eligible approvers. No additional Super Admin is planned now.
- Admin setup and resets use verified account-holder email delivery after the
  existing delivery infrastructure is verified for Admin use. Proposed setup
  and reset lifetimes are 24 hours and 15 minutes. Fresh reauthentication may
  be valid for at most five minutes.
- Temporary passwords, raw tokens, token digests and password hashes are kept
  out of management responses, logs and audits. Self-service password changes
  remain separate from administrator-initiated resets.
- Retire the Staff-mounted protected role-change route and close direct runtime
  bypasses before enabling any new protected lifecycle writes. Account creation,
  credential issuance, protected role changes, suspension, reset, session
  revocation and approval workflows are outside this read-only increment.

## Phase 04.3 prerequisites and legacy route retirement

An isolated qualification browser session verified `SYSTEM_ADMIN` with 11
effective grants. Direct navigation to Administrator Accounts showed Access
denied and issued zero Administrator Accounts API requests. The capture used
a new private browser profile and the profile was removed after the check.

The Staff-mounted protected role-change endpoint has been removed from local
source. Qualification still grants `fitpod_shared_runtime` EXECUTE on the
owner-defined `fitpod_change_admin_role(uuid,uuid,text,text)` function. The
function accepts an actor ID and checks eligibility, while fresh proof bound to
that actor's browser session is absent. The guarded
[revoke proposal](../database/proposals/admin_legacy_role_change_revoke.sql)
removes only that EXECUTE grant. The
[rollback proposal](../database/proposals/admin_legacy_role_change_revoke_rollback.sql)
restores the original grant and would reopen that direct runtime path. Seek
explicit approval before either operation. Both leave the function, account
data, role grants and last-eligible-Super-Admin triggers intact.

Brevo supports transactional messages. FitPod's existing adapter renders
Customer password recovery only. Its local delivery guard permits one
approved recipient on a different test branch. Administrator qualification
has no configured Admin sender, approved HTTPS setup origin or scoped
transactional credential. Prior Customer delivery verifies the Customer flow.
Confirm the Admin sender and domain in Brevo, the HTTPS origin, restricted
server-side credential, message tracking and retention settings before
enabling Admin invitations. Provider request acceptance and inbox receipt are
separate delivery outcomes.

The pending creation design must preserve these boundaries:

- Require an eligible `SUPER_ADMIN`, `admin.portal.access`,
  `admin.portal.full_access`, `admin.admin_membership.manage` and
  `admin.security.manage`. Verify the current password with the existing
  bcrypt identity path and issue single-use proof bound to the verified actor,
  persistent session, operation and reviewed input. Proof expires at most five
  minutes after password verification. Refresh or an access-token issue time
  cannot establish fresh password verification.
- Serialize provisioning with the existing lifecycle lock. The creation
  transaction must recheck normalized identifiers across all lifecycle states,
  insert a login-ineligible account and its exact `SYSTEM_ADMIN` assignment,
  issue a 24-hour digest-only challenge and record an audit event. Concurrent
  writes must rely on a database-enforced uniqueness policy. Before enabling
  this path, account for both the legacy function and effective base-table
  writes available to current runtimes.
- Setup consumes an unexpired challenge once and atomically installs the
  bcrypt password and activates the same pending account. Reissue replaces its
  challenge under the same lock. An uncertain send must leave the account
  pending. Reissue after a failed or uncertain send must revoke any previous
  link and preserve the existing account. A provider acceptance must never
  imply setup completion.
- Propose a separate durable event projection based on protected lifecycle
  provenance recorded in the same transaction. The approved Phase 04.2 view
  remains unchanged. Keep credential data and provider payloads out of both
  the audit projection and management responses.

## Phase 04.3 local implementation

The application mounts the setup routes with no delivery adapter by default.
The capability response remains disabled and write requests fail closed.
Disposable tests inject an adapter in process. The application does not have
a mock delivery endpoint or any Customer recovery configuration changes.

| Endpoint | Behavior |
| --- | --- |
| `GET /api/admin/administrator-accounts/setup-capability` | Reports whether the authorized browser session can use setup. |
| `POST /api/admin/administrator-accounts` | Reviews and creates only a pending System Admin. Accepts name, email, employee code, approved reason and the acting administrator's current password. |
| `POST /api/admin/administrator-accounts/:id/setup` | Rechecks the acting administrator's password and replaces the pending account's previous setup link. |
| `POST /api/administrator-setup` | Accepts a setup code and matching new password fields from the configured HTTPS origin. Returns HTTP 204 on activation. |

The management responses contain only the account ID and setup and delivery
states. Setup is shown as Pending Setup while the underlying account is
suspended and holds an unusable password sentinel. Bcrypt verification issues
an internal receipt valid for at most five minutes. PostgreSQL uses the receipt
once for the exact reviewed input, actor and live persistent browser session.
The 24-hour setup challenge stores a purpose-bound SHA-256 digest. The setup
page removes the fragment from the browser history entry, and successful
activation clears the stored digest.

The database serializes account creation and identifier checks, including
inactive and deleted identities. A request that repeats an existing email or
employee code receives a conflict. A delivery failure leaves the original
account pending. A definite rejection is recorded as failed. A timeout or
uncertain result remains unknown and its link is unusable until delivery
acceptance is recorded. Reissue invalidates the previous challenge. A send
with unknown status has a 30-second reissue cooldown to avoid overlapping
delivery attempts. Provider acceptance confirms submission to the provider.
Password setup is the event that activates the account.

### Module 01 delivery contract

After verification, pass `{ pool, origin, delivery }` as the third argument
to `mountAdministratorAccounts` at Express composition time.

- `pool` connects as the dedicated `fitpod_admin_setup_runtime` login over
  verified TLS. Use the reviewed branch and database and the Phase 04.6.2
  membership and base-table restrictions below. Supply connection credentials through
  the deployment secret store. Keep this pool separate from the Admin read pool.
- `origin` is the exact approved HTTPS origin without a trailing slash. It must
  serve `/admin/setup` and its same-origin API. Preserve the original host and
  browser Origin through the trusted proxy. Configure a bounded database
  statement timeout and keep SQL parameters and request bodies out of logs.
- `delivery` must expose `verified: true` only after the Admin sender,
  account-holder delivery configuration, tracking and retention have been
  verified. Implement async
  `sendSetup({ to, issuanceId, setupUrl, expiresInSeconds, signal })`.
  Send only to `to`, honor the abort signal, and use `issuanceId` as the
  provider-side idempotency identifier when supported. Use the URL verbatim
  with click tracking disabled. Never retain the URL in application logs,
  analytics or retry queues.
- Resolve to `'accepted'` for confirmed provider acceptance and `'failed'`
  for a definite rejection. Reject or resolve to `'unknown'` on timeout or
  ambiguity. The setup service bounds the wait to eight seconds. Provide no
  provider response body, identifiers, error details or secrets to the browser.

### Database rollout proposal

Use the [read-only preflight](../database/proposals/admin_system_setup_preflight.sql)
to verify the target, restore point, exact protected grant sets, effective
runtime privileges and callable definer functions. Review existing privileged
functions for paths that can write protected records. Run the separately
approved legacy EXECUTE revoke before the
[setup migration](../database/proposals/admin_system_setup.sql). The migration
checks the exact existing grant sets and requires an already provisioned,
non-elevated dedicated login satisfying the Phase 04.6.2 membership guard. It adds three owner-only
tables, two sanitized read views, six narrowly granted setup functions and
protected-write triggers on the existing identity and grant tables. Existing
last-eligible-Super-Admin and session-retirement triggers remain in place.

The historical Phase 04.2 view is unchanged. Setup events use a separate
allowlisted projection, backed by its own append-only lifecycle records.
Creation, reissue and activation write their event in the same transaction
as the corresponding account or challenge change. Read access is limited by
the existing API audit grant. A later role change does not remove those events
from the setup projection.

The [rollback](../database/proposals/admin_system_setup_rollback.sql) removes
only the new schema objects and refuses to run if setup or audit records exist.
After provisioning begins, disable the adapter and review a data-preserving
rollback. Keep the legacy EXECUTE grant revoked. A qualification apply,
delivery enablement and authenticated setup using an approved test mailbox
require separate review. No live SQL or email was executed during development.

## Phase 04.4 Administrator lifecycle and session management

The management API applies lifecycle changes only to another protected
`SYSTEM_ADMIN`. It requires an eligible `SUPER_ADMIN`, the existing portal,
membership and security grants, and a fresh password check bound to the
persistent session, action, target and reviewed input. The receipt expires
after at most five minutes. `POST /api/admin/administrator-accounts/:id/lifecycle/:operation`
accepts the detail response's opaque `version` and the current password.
Profile edits accept only `name`. Other actions accept an allowlisted reason.
Email and employee code stay read-only. A stale version returns HTTP 409.

| Operation | Effect |
| --- | --- |
| `profile` | Updates the name without changing permissions, credentials or sessions. |
| `suspend` | Suspends an active System Admin and retires existing session families and the stateless binding in the account transaction. |
| `reactivate` | Requires usable credentials and current protected membership. Pending setup and reset locks prevent reactivation. New sign-in is required. |
| `revoke-sessions` | Retires all unrevoked browser and tab sessions, plus any legacy portal sessions for the target. Rotates the stateless binding and records the number of affected session rows. |
| `reset` | Locks the current credential, retires session families and the stateless binding, and issues a 15-minute reset challenge. Authorized reissue replaces the previous challenge. |

Reset challenges use a separate digest namespace and the same account-holder
password policy as setup. Redeem them once at `POST /api/administrator-setup/reset`
using the fragment delivered for `/admin/reset-credential`. Failed, uncertain,
or expired delivery leaves a locked account. A successful reset restores an
account that was active before reset. A pre-existing administrative suspension
stays in effect, and previously revoked sessions stay revoked in both cases.

The database writes lifecycle audit events in the same transaction as their
changes. The separate read projection contains actor, target, action,
timestamp, correlation ID, allowlisted reason and session count. It contains
no credential material, profile text or provider payloads. The Phase 04.2
projection and the Phase 04.3 setup history remain in place.

### Rollout and Module 01 reset delivery

Retire the legacy role-change execution grant first, then apply Phase 04.3
and verify its dedicated runtime, protected-write triggers and status and
audit projections. Review the protected-grant sets, session triggers,
recovery point and qualification target with the
[Phase 04.4 preflight](../database/proposals/admin_system_lifecycle_preflight.sql).
The [lifecycle proposal](../database/proposals/admin_system_lifecycle.sql)
adds owner-only reset and audit storage, narrow definer functions, sanitized
read views, and session guards that prevent clearing existing revocations or
moving session rows to another user. It leaves the phase 04.3 write guards
and last-eligible-Super-Admin protections installed. It also removes the
dedicated writer's direct verifier lookup. The authentication pool checks
the password before the writer obtains a session-bound receipt. Disable setup
writes during migration and enable them through the updated composition after
verifying the new ACL. Its
[rollback](../database/proposals/admin_system_lifecycle_rollback.sql) removes
only these additions and refuses to drop lifecycle or reset records. Once
records exist, disable lifecycle enablement and review data preservation
before attempting rollback.

Pass `lifecycle: true` with the existing dedicated pool and approved HTTPS
origin at Express composition only after the migration and runtime checks
have passed. Composition passes the separate authentication/read pool to
the setup service. Non-email lifecycle controls can run without a delivery adapter.
Enable resets by supplying a verified adapter with async
`sendReset({ to, issuanceId, resetUrl, expiresInSeconds, signal })`. The
adapter follows the same acceptance, definite rejection and unknown outcomes
as `sendSetup`, honors cancellation, uses the issuance ID for idempotency
where supported, and delivers only to the account holder. The reset URL uses
a 15-minute lifetime and must be passed verbatim without click tracking or
logging. Without this verified method the reset request fails before touching
credentials or sessions. The qualification writer pool opt-in is described below.

Qualification readiness requires separate migration approval, runtime
privilege verification, a verified Module 01 reset adapter, and authorized
browser and mailbox verification. No qualification writes or real deliveries
were used to implement this increment.

## Phase 04.5 Protected Administrator Approvals

Administrator Accounts adds a separate approvals list and detail view.
Eligible Super Admins with the existing portal, membership and security
grants can request System Admin promotion or Super Admin demotion,
suspension, reactivation, credential reset or reissue, and session revocation.
Both the requester and the deciding administrator must reauthenticate in
their own persistent browser session. An approver or rejector must be
independent, and the target cannot participate. The requester can cancel.

The request ID is the correlation identifier and the idempotency key for
creation. Each request binds the target, exact target version, operation,
reason, requester session and authorization version, creation time and
expiry. Promotion means System Admin to Super Admin. Demotion means Super
Admin to System Admin. The operation encodes those transitions without
accepting an arbitrary role code. Decision proofs are valid for up to five
minutes and bind the immutable request details. Pending requests expire after
24 hours. An expired entry reads as expired immediately and is recorded as a
terminal event when decided or replaced. Terminal states are executed,
rejected, cancelled, expired and invalidated.

Execution is serialized under the existing lifecycle advisory lock. The
transaction consumes decision proof, rechecks both eligible administrators,
locks and checks the current target and version, and commits the decision,
mutation, session retirement and sanitized audit event together. The
requester's original session must still be live. A stale target or an
ineligible requester produces an invalidated request. Repeated decisions
return the terminal state and do not execute or deliver again. No single
approver fallback exists. The separately reviewed operator bootstrap remains
outside this workflow.

A Super Admin reset uses the Module 01 `sendReset` contract from Phase 04.4.
Both request and approval fail closed if verified delivery is unavailable.
Execution locks the password and retires existing sessions before delivery.
A failed or uncertain delivery leaves the account locked, and reissue
requires a new dual approval. Redemption links the active issuance to an
executed protected reset. The reset lifetime, single-use behavior and
pre-existing suspension rules stay the same.

### Migration ordering and rollback

1. Keep the Staff-mounted role-change route retired. Apply the separately
   approved legacy database EXECUTE revoke.
2. Apply Phase 04.3 and verify the dedicated writer and protected identity
   write guards.
3. Apply Phase 04.4 and verify the lifecycle functions, reset projection,
   session retirement and irreversible revocation guards.
4. Run the [Phase 04.5 read-only preflight](../database/proposals/admin_dual_approval_preflight.sql).
   Confirm the qualification target and recovery point, the exact 56 and 11
   grants, protected triggers, and lack of legacy execution for the restricted
   runtimes. Apply the reviewed
   [approval migration](../database/proposals/admin_dual_approval.sql)
   under the verified owner. It adds owner-only workflow tables and restricted
   entry points, and extends reset redemption to recognize an approved
   protected issuance. It adds no Admin permission codes or role grants.
5. Configure the qualification writer after ACL verification. The application
   has neither flag enabled without the optional qualification writer URL.
   Verify the workflow using authorized actors and an
   approved mailbox under a separate qualification approval.

The [rollback](../database/proposals/admin_dual_approval_rollback.sql)
restores the Phase 04.4 reset redemption definition and removes only approval
objects. It refuses to run once approval or audit records exist. Disable
approval controls and retain the database objects for a data-preserving
review, particularly while a protected reset is outstanding. Preserve the
legacy EXECUTE revocation, last-eligible-Super-Admin guards, and prior
audit history.

## Phase 04.6.2 Restricted Administrator writer

Qualification catalog inspection found no dedicated writer. Existing restricted
logins have PostgreSQL 18's automatic creator edge from the bootstrap role
(`cloud_admin`, OID 10) to `neondb_owner`, with `ADMIN TRUE, INHERIT FALSE,
SET FALSE`. Ordinary Neon SQL provisioning creates that edge. PostgreSQL
reserves its removal to the bootstrap administrator. Neon Console and default
API creation grant elevated membership. The CLI read-only and read-write
presets grant data access beyond this writer's scope.

Phase 04.3 installs an owner-only guard reused by Phases 04.4 and 04.5. The
guard permits zero outbound memberships and at most the single automatic
inbound edge, with the exact creator, grantor and flags above. Schema creation,
object ownership, elevated attributes, protected table or column access,
legacy execution and unexpected callable definer routines are rejected. The
owner can administer and delegate the writer role. Keep owner credentials
outside application runtime and recheck catalog membership after provisioning
or credential rotation.

Proposed qualification-only provisioning under a separate approval, using
the approved direct owner connection and successful identity verification:

```sql
CREATE ROLE fitpod_admin_setup_runtime
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
```

Set its credential through a secure operator prompt such as psql's
`\password fitpod_admin_setup_runtime`. Confirm the automatic edge and
effective privileges before migration. Qualification already supplies
`CONNECT` and public schema `USAGE`. Apply the legacy EXECUTE revoke, then
the revised Phase 04.3, 04.4 and 04.5 proposals in order. Phase 04.4 removes
the intermediate verifier grant. Phase 04.5 leaves nine directly granted
workflow routines. Existing PUBLIC PostgreSQL capabilities and Booking
invoker functions retain their current ACLs. Those invoker functions confer
no Booking table access. PUBLIC trigger routines provide no standalone
execution path.

After all migration and privilege checks pass, configure the local backend:

```dotenv
FITPOD_ADMIN_SETUP_DATABASE_URL=postgresql://fitpod_admin_setup_runtime:synthetic-fixture-password@<approved-direct-qualification-host>/fitpod_db?sslmode=verify-full&channel_binding=require
ADMIN_SESSION_ORIGIN=https://localhost:5173
```

Keep the shared authentication/read pool on the existing `DATABASE_URL`.
The writer uses a separate two-connection pool, verified TLS and channel
binding, and a per-connection identity, membership, ownership and ACL check.
It is qualification-only. Leave the URL blank to keep lifecycle and approval
writes disabled. The default composition has no email adapter, so account
setup and reset remain disabled. Verified Module 01 delivery is a separate
enablement decision.

For rollback, remove the writer URL and drain the application connections
first. Run the existing reverse order only while the rollback guards permit
it. Keep the legacy EXECUTE grant revoked. If writer retirement is approved,
disable its login and remove its grants before dropping it. Preserve
protected account, credential and audit records if any rollback guard
refuses. Provisioning, credential issuance, migration execution and live
enablement remain subject to explicit qualification approval.

## Phase 04.6.3 qualification verification

All four migrations committed in the reviewed order on qualification. The
pre-apply recovery point was 2026-12-31 08:10:15.573 UTC at WAL `0/7B8FFB8`.
The restricted writer pool passed TLS and channel-binding verification with
nine workflow grants. Effective Admin grant sets remained exactly 56 and 11.
HTTPS health returned 200.

The operator subsequently reported **16/16 manual authenticated checks
passed** on qualification, comprising **9/9 Super Admin** and **7/7 System
Admin**. This closes the authenticated checks left pending after the private
browser timed out. These are operator-reported results. Email-dependent
creation and reset remain disabled.

## Phase 04.6.4 qualification proposal

Target project `young-morning-07785860`, branch
`fitpod-admin-qualification` (`br-late-frost-aowmpi1h`), database `fitpod_db`.
Both existing accounts retain their credentials, roles and grants. The
existing Super Admin may act as requester or independent approver.

| Disposable account | Email | Employee code | Existing role |
| --- | --- | --- | --- |
| FitPod Qualification Approval Tester | `phase0464-approver@fitpod.invalid` | `Q0464-APR-001` | `SUPER_ADMIN` |
| FitPod Qualification Lifecycle Tester | `phase0464-target@fitpod.invalid` | `Q0464-TGT-001` | `SYSTEM_ADMIN` |

Two additional accounts are the minimum. Together with the existing Super
Admin, the disposable approver provides two independent actors outside the
single disposable target. Promote that target temporarily to cover protected
Super Admin operations. Both email addresses are reserved test identifiers.

### Proposed provisioning

Use a separately approved, audited operator bootstrap. Reconfirm the exact
target and direct connection as `neondb_owner`, the installed migrations and
legacy EXECUTE denials, the exact approved 56/11 grant sets, and the authorizing
eligible Super Admin `admin@fitpod.lk` / `ADM-001` /
`dfbeadb4-035c-4c70-906b-9292a38e460e` with effective membership and security
grants. Abort if either identifier matches any current, inactive or deleted
account. Reconfirm a fresh point-in-time recovery point and record baselines.

Create both accounts in one guarded transaction using advisory lock
`pg_advisory_xact_lock(46190,1)` and `SHARE ROW EXCLUSIVE` locks on
`public.users` and `public.staff_profiles` for normalized uniqueness checks.
Use bounded timeouts and revalidate eligibility, grants and duplicates under
the lock. Capture separate passwords privately, apply the existing password
rules and bcrypt cost 10, and bind only the verifiers. For each account insert
one `users` row (`STAFF`, `ACTIVE`), one `staff_profiles` row with the stated
employee code and existing role ID, and one matching `staff_roles` assignment
with the authorizing user ID as `assigned_by`. Insert a sanitized
`staff_management_audit` event with action `admin.operator_bootstrap`, the
authorizer as actor, the new user as target, a new correlation UUID, null
before values, and after values limited to role, status, test purpose and
operator-bootstrap provenance. Record the actual operator with the correlation
IDs. Verify each identity, profile, assignment, effective grants and audit
row before commit. Keep all guards enabled.

### Proposed live sequence

| Step | Expected result |
| --- | --- |
| Baseline | Both existing accounts still sign in with exact grants. The disposable System Admin has 11 grants, sees Access denied on protected routes, and receives HTTP 403 from protected APIs. Setup and reset controls stay unavailable. |
| Profile | Edit only the disposable target's name. A stale version returns HTTP 409. Email, employee code, credentials and sessions stay intact. |
| System Admin lifecycle | Freshly reauthenticate, suspend the target, then verify login and refresh denial. Reactivate with the current version and usable credentials. A new login succeeds and revoked sessions stay revoked. Revoke all target sessions while active and verify the audit count and old-session denial. |
| Approval negatives | Test requester self-approval, target decision attempts, a wrong password, and unauthorized direct mutation. Each is denied. Exercise cancellation and independent rejection. Verify terminal state and no target mutation. |
| Promotion | Independently approve the request after fresh reauthentication. The target receives exactly 56 grants and loses all previous System Admin credentials. Replay the decision and verify one execution event. |
| Super Admin lifecycle | On the promoted disposable target only, independently approve suspension, reactivation and forced session revocation. Validate the protected direct-action denial, fresh login after reactivation and unchanged original accounts. |
| Demotion and exit | Independently approve demotion of the disposable target. Old Super Admin access fails and fresh login has 11 grants. Recheck both original accounts and the audit trail. Suspend the disposable System Admin target as the final approved test action. |

Use separate browser profiles. Before each revoking action establish
independent browser and tab session families and a stateless bearer where the
live configuration supports them. Verify old bearer access and credential
refresh work before the action and are rejected afterward. Confirm retained
revocation rows, rotated stateless binding, unchanged non-target sessions,
and an audit count matching the affected persistent session rows for explicit
revocations. Report protocols reached only by existing fixtures as fixture
coverage. Keep expiry, competing approvals and forced rollback in existing
disposable tests unless separately approved for live execution.

### Recovery and approval boundary

Capture and verify a fresh qualification timestamp and WAL within the restore
window immediately before provisioning. Roll back the whole provisioning
transaction on any mismatch before commit. After commit, stop on unexpected
authorization, grant, audit or session behavior. Preserve the audit trail and
use approved, version-checked compensating actions on the disposable target
only. Revoked sessions require fresh sign-in. A qualification branch restore
requires separate approval and review of writes after the recovery point.
Retire the disposable Super Admin separately through the audited operator
policy if two independent approvers are unavailable. Account creation and live
mutations remain pending explicit approval of this proposal.

### Phase 04.6.4 qualification results

The operator bootstrapped and audited the two approved disposable accounts
on qualification. The verified pre-bootstrap recovery point was
2026-12-31 08:28:53.104 UTC, WAL `0/7C682A8`. The independent actors were
the existing Super Admin and the disposable approver. Every lifecycle
mutation targeted the disposable lifecycle tester.

- Live checks passed for profile editing, stale-version rejection, System
  Admin suspension and reactivation, original browser bearer and refresh
  rejection, and System Admin directory denial.
- Forced revocation returned HTTP 200. The audit event at
  2026-12-31 08:31:42.592 UTC, correlation ID
  `0fab3b23-76e6-4e2e-a709-e4b0f74c044c`, recorded one revoked session.
  The old browser bearer and refresh returned HTTP 401. The subsequent
  fresh login hit the five-per-minute limiter and returned HTTP 429.
  The stored session and audit matched the committed response. The
  revocation was not repeated.
- After cooldown, independent promotion, protected suspension and
  reactivation, and demotion each executed once. The requester and target
  decision attempts and the direct protected suspension were denied.
  Approval replay produced no second execution. The target regained the
  exact 11 System Admin grants and protected-route denial after demotion.
  The exact 56 Super Admin grants were preserved.
- All four approvals had a 24-hour lifetime. Live expired-request
  rejection was not exercised. Historical tab and stateless credentials
  and the pre-revocation binding were unavailable for live replay or
  comparison. Expiry rejection, last-eligible protection, and the
  additional credential variants retain disposable fixture coverage.
- Both original accounts and grant sets were preserved. Email-dependent
  creation and reset stayed disabled.

### Disposable account retirement

The read-only retirement preflight confirmed both disposable identities
and a qualification recovery point at 2026-12-31 08:39:23.615 UTC,
WAL `0/7C77BE0`. The disposable Super Admin had only one eligible
independent actor outside the target. The standard dual-approval operation
therefore cannot retire that account. The operator bootstrap exception
does not authorize ad hoc retirement.

The approved System Admin suspension returned HTTP 200. Qualification
confirmed `phase0464-target@fitpod.invalid` is `SUSPENDED`, still has the
existing System Admin role, and has zero unrevoked browser/tab and legacy
portal sessions. The event was recorded at 2026-12-31 08:39:58.883 UTC
with correlation ID `215a62d7-1a62-4308-896f-dbacd89d2bca`. The disposable
approver remains active pending separate operator review. Both original
accounts remained active with their existing roles and exact grant sets.

Proposed for separate operator-procedure review: use a verified direct
`neondb_owner` qualification connection, a fresh recovery point and the
existing lifecycle advisory lock. Lock and revalidate the exact disposable
Super Admin ID `863fe7a7-a474-42cc-b2b3-d0f4a12c198d`, email, employee code,
protected role assignment and active status. Verify a different eligible
Super Admin remains and the original accounts match their baseline.
In one transaction set only the disposable account to `SUSPENDED`,
advance its record timestamp and allow the installed retirement triggers
to rotate the authentication binding and revoke sessions. Keep the
last-eligible guard and all existing privileges in place. Append a
sanitized operator retirement event with unique correlation ID, target,
authorization and operator provenance. Verify session and account state
before commit and roll back on any mismatch. Review the audit event
contract and exact transaction separately before executing it.

The final review artifact is
[`admin_qualification_0464_approver_retirement.sql`](../database/proposals/admin_qualification_0464_approver_retirement.sql).
Execution approval must identify the original Super Admin as the authorizer
and confirm the one-time owner operation. Capture a fresh verified Neon
point-in-time recovery point and compare both effective permission arrays
with `admin-rbac.phase-02.json` immediately before execution. Stop on any
guard failure and roll back the transaction. Archive only the sanitized
operator identity, approval reference, checksum and returned correlation ID.

After commit, independently verify that the target remains a protected
Super Admin assignment with status `SUSPENDED`, both session tables show
zero unrevoked rows for that target, and the audit row matches the returned
correlation ID and bootstrap provenance. Recheck the original two accounts,
the original eligible Super Admin and the exact 56 and 11 effective sets.
The bespoke operator event is stored in the existing owner audit table.
The installed runtime audit projections retain their existing allowlists.
If recovery is needed after commit, preserve history and obtain separate
approval for a compensating operation or restore. A successful retirement
does not restore any retired sessions on later reactivation.

#### Qualification retirement result

On 2026-12-31, the approved transaction committed on qualification branch
`br-late-frost-aowmpi1h`, database `fitpod_db`, as `neondb_owner`.
The authorizer was `admin@fitpod.lk` (`ADM-001`). The executed file matched
SHA-256 `66c69df47bcb054261264594cfa178a042e67d56a51a98ee42e8ca611f4b6598`.
Neon accepted the pre-write recovery timestamp `2026-12-31T08:45:37.875Z`
for a same-branch point-in-time schema comparison.

Post-commit checks confirmed `phase0464-approver@fitpod.invalid`
(`Q0464-APR-001`) is suspended, its stateless authentication binding
rotated, and both session tables contain zero unrevoked sessions for it.
The owner audit table holds one matching `admin.operator_retirement` event
with correlation ID `378950bc-5373-412d-af9f-b68e81c1bbee`.

Both original administrators retained their status, protected role and
authentication binding. The exact 56 and 11 permission sets matched the
preflight. The original Super Admin remains eligible, both protected
triggers are enabled, and the restricted writer isolation check passed.
The approved transaction preserved account and audit history and made no
changes to the dual-approval workflow.

### Checkpoint limitations

- Module 01 verified Administrator email delivery is still required. Setup
  and reset delivery were exercised with isolated fixtures only and remain
  disabled in qualification. Production rollout has not been performed.
- Historical browser bearer and refresh rejection was verified live. Old
  tab and stateless credentials were unavailable for live replay. Live
  approval expiry was not exercised. Both retain disposable fixture coverage.
- Intermittent HTTP 503 responses remain unresolved. Their root cause is
  unconfirmed. The separately reconciled HTTP 429 came from the subsequent
  login rate limit.

### Applied qualification SQL

The Phase 04.2 audit view was installed separately using the SQL documented
above. The Phase 04.6.3 transaction order and raw SHA-256 values were:

| Order | File | SHA-256 |
| --- | --- | --- |
| 1 | `admin_legacy_role_change_revoke.sql` | `3e26856030d2b7c380c2df239d1f60b5678548bd4a76b86c0acd37d03366632b` |
| 2 | `admin_system_setup.sql` | `8a95f03b63690304376c0869f18dc8245e2db49fdc231b15e62dd70939f8fab6` |
| 3 | `admin_system_lifecycle.sql` | `31b5e28e267467ac5d2603d4aa46a7ff0ee969e6f67103999d06027378f28188` |
| 4 | `admin_dual_approval.sql` | `9cbcd70d85cb86632e305b84b7a9ad4dacb1e99a11b06e6195d2bffbe6683162` |

The one-time retirement SQL and its separate approval are recorded above.
The proposal directory attributes preserve the reviewed SQL bytes on checkout.

### Production writer gate

The Administrator writer now accepts the approved production branch only when
the deployment explicitly sets `FITPOD_ADMIN_SETUP_PRODUCTION_ENABLED=true`.
The default is `false`, so a production URL alone cannot enable lifecycle or
approval writes. The writer still requires the direct
`fitpod_admin_setup_runtime` URL, verified TLS, channel binding, the matching
`fitpod_db` branch and the restricted routine ACL check. Qualification remains
the default local target. Production enablement requires the read-only
preflight, a fresh recovery point, the ordered migrations and separate release
approval described below.
