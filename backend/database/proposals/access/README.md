# Smart Access • disposable proposal only

Pending database, Booking and security owner approval. **Do not run in Neon.**
All eight files check the fixture owner, database, server address and absence of
the Neon branch setting. No application startup loads these files.

From backend on Windows with local PostgreSQL 18 installed, run the following
in a test shell. The binary path is for the existing temporary-cluster helper.
No database URL is needed.

```powershell
$env:FITPOD_STAFF_SESSION_PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
node --test tests/accessRepository.postgres.test.js
```

The harness initializes a new loopback cluster with ephemeral SCRAM authentication,
checks its data directory, loads synthetic rows and tears it down. It reuses the
Booking confirmation migration and consolidated retirement projection. This is a
projection of the relevant catalog, not a production dump. Financial and unrelated
tables are deliberately reduced. Role tests run with SET ROLE in dedicated connections.
The NOLOGIN worker is a grant target. No provider account or worker login is provisioned.

## Installation and disable

Run 01 through 07 in numerical order inside the fixture. Repeat 01 and 07 for
verification. DDL 02–06 is one-shot and conflicts must fail rather than overwrite
objects. 08 is a separate, repeatable emergency disable. Quiesce submitters and
finish in-flight transactions before disabling. Revoke new enqueue first, cancel
remaining active generations, and process outstanding checks and removals. Run 08
again after all rows are terminal. Never drop tables, roles or confirmation evidence.
A claim lost before dispatch is uncertain too. If lookup cannot resolve it, leave
it quarantined for owner investigation. No automatic second creation.

## Evidence decision

A. Evolving public.access_logs would preserve its existing booking and customer
indexes. It requires changing mandatory customer attribution, SUCCESS/FAILED
semantics, event identity, timestamps, permissions and existing consumers.
A keypad credential alone cannot identify a participant.

B. Use fitpod_access.booking_access_events provisionally. Immutable to runtime
roles, it supports an unknown actor, deduplication and source-specific evidence.
This costs another table and a future reporting decision. Never dual-write.
Physical ingestion is ungranted. A later verified adapter must define provider
event identity and mapping before enabling it. Events here are provision-scoped.

## Operational boundaries

Enqueue and cancel take an existing transaction client. Never poll for paid rows.
Creation requires a same-transaction confirmation timestamp and synthetic mapping.
Only generation one can be enqueued. Rotation needs a separately reviewed protocol.
The worker connects separately and executes each operation in autocommit.
An expired lease triggers a status lookup under the same key. lease_task prevents
a status-only claim from retrieving a credential or converting an uncertain write
to a safe retry. The provider reference in this fixture is the mock creation key.
The mock is volatile. Only the database lifecycle survives a process restart.

A RESTRICT foreign key prevents deletion of confirmation or booking evidence with
linked access records. Review archival and retention before deployment. Remove no
guards. Physical deployment additionally needs an approved worker identity,
credential key isolation, provider capability evidence, secure customer disclosure,
bounded retries and operator escalation. No physical operations are supported here.
