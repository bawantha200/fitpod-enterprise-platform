# Smart Access database review • Phase 09.7

## Scope

Decision requested for design review only. No Neon script is supplied or approved.
The eight proposals under backend/database/proposals/access intentionally require
a loopback fixture, postgres database and fitpod_fixture session. They must remain
guarded. The persistent rehearsal uses a fresh, independent PostgreSQL 18 cluster,
an OS-private path, a random cluster marker, exact host/port/role checks and a
synthetic baseline. The installation wraps scripts 01–07 in one transaction,
preserving identity predicates and resetting roles between scripts. The mock
login and synthetic baseline are local-only. Do not copy them to Neon.

## Why two tables

Existing public.access_logs ties an access observation to a customer. It cannot
safely represent a shared keypad event with unknown entrant, a pending credential,
a lease, or a provider retry. Leave its rows and meaning unchanged. The access
schema separates current intent from an append-only record of observations.
There are no new passcode or financial columns on public.payments or bookings.

### booking_access_provisions

| Columns | Reason |
|---|---|
| id | Stable internal identity for this provision. |
| booking_id | Links to the retained booking confirmation. Restricts deletion. |
| generation | Separates authorized replacements from retries. |
| provider | Identifies the simulator. Only MOCK is allowed here. |
| device_reference | Snapshots the original target for later removal even after reassignment. |
| provider_credential_ref | Identifies an installation confirmed by the provider. |
| desired_state | Records immediate application authorization or revocation. |
| provider_state | Separately records verified, pending, uncertain or terminal provider outcomes. |
| operation_key | Prevents duplicate commands and preserves ambiguous operation identity. |
| attempt_count | Bounds retries even across crashes. |
| next_attempt_at | Schedules backoff and parks unresolved work for review. |
| lease_token | Rejects superseded completions. |
| lease_until | Allows recovery after a worker disappears. |
| lease_task | Distinguishes commands from reconciliation reads. |
| last_error_code | Restricts diagnostics to approved reason codes. |
| last_verified_at | Separates evidence freshness from ordinary updates. |
| created_at, updated_at | Establishes queue age and latest change. |

Check one unresolved generation per booking, unique operation and provider references,
and the due-time, lease and device indexes. No worker table access is required.

### booking_access_events

| Columns | Reason |
|---|---|
| id | Immutable event identity. |
| booking_id, provision_id | Composite relationship prevents mismatched booking evidence. |
| actor_customer_id | Optional application actor only. Never infer a physical entrant. |
| event_source | Distinguishes application, worker, simulator and provider. |
| event_type | Describes provisioning, removal, expiry, disclosure or keypad observation. |
| outcome | Separates requested, pending, confirmed, denied, failed and unknown. |
| reason_code | Sanitized operational classification. |
| provider_event_ref | Deduplicates observations by provision and source. |
| occurred_at, recorded_at | Preserves source time separately from ingestion time. |

The schema allows additional event categories. The current customer history screen
uses the legacy demo history. It does not publish all durable operational events.

## Permissions and rollout gates

- The non-login executor owns the schema and fixed-search-path functions. Verify
  each underlying column grant, inherited memberships, PUBLIC defaults and security
  definer ownership independently against any proposed deployment target.
- Booking can enqueue, cancel and request presentation. The presentation function
  reveals only a state. The authenticated Booking query owns payment, identity and
  participant checks. Do not expose that function directly to customers.
- The worker can claim, retrieve an encrypted credential for a valid creation
  lease, finish and record simulated events. It cannot write financial tables or
  read the queue directly. No production worker or hardware grants are proposed.
- Require independent owner review of target schema, role provisioning, evidence
  retention, encryption rotation, device mapping, incident response, provider
  deduplication, revocation guarantees, external settlement replay and rollback.
- Preserve the Booking decision, publication, confirmation and retirement checks,
  all original transactions, refunds, cohorts and access_logs. No backfill or
  historical provisioning. Never copy shared records into a rehearsal.

## Safe disable

For local rehearsal stop the launchers and keep the private directory intact.
Proposal 08 is a destructive-to-availability emergency procedure for a disposable
fixture, not normal shutdown. Quiesce settlement writers first, fail closed on
disclosure, disable new intents, preserve unresolved create keys, and continue
restricted reconciliation and removal. Check review-required cases individually.
Revoke the remaining worker and cancellation permissions only when every operation
is terminal. Never drop evidence, reset a lease to infer success, or use CASCADE.
A shared deployment would require a separate approved disable script and compatible
application rollback. Do not roll back to an unguarded legacy disclosure path.
