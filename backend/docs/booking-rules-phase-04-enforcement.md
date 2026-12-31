# Phase 04.1 local enforcement checkpoint

Review alongside booking-rules-phase-04-1.md. No shared installation or activation. Do not apply these files to a shared database. The audit's three decisions were approved for isolated development. Qualification is incomplete.

## Installation and trust boundary

Use the two unchanged foundation migrations in manifest order, then the three new files in database/checks/booking_enforcement_sha256.json. Verify SHA-256 on LF bytes. Each migration runs transactionally under a three-second lock timeout. No grants to application users, role creation, backfill, baseline or activation are included.

| File | SHA-256 | Effect |
|---|---|---|
| 20261223_03_booking_decision.sql | 3ceb9ebe718f10b31529d2c6b475b4a8b7dbb0f438d6c26d11b10d43a715967b | Nullable paired configuration_decided_at timestamptz and configuration_revision bigint referencing unique revision_number. Finite timestamp and both snapshots required together. Row trigger rejects changes including historical fabrication. |
| 20261223_04_booking_writer.sql | 1fa553e7d7cb33657b31bde1d94fd2e459eeaa7d0f98e2d21a3839bff50ab5ce | Replaces decision trigger body, adds deletion and truncate protection, owner-controlled mode function returning false, and restricted issue_booking primitive, partial index on issued revisions, deferred shared workflow validation and guards on workflow, participant, term and authorization tables. Requires December 6–9 group migrations first. |
| 20261223_05_booking_confirmation.sql | c61865b9a3ed4c3a9fe37e0015b1b538cb295c55e0695fd1d3290336c951ff40 | Protects original transaction timestamp and booking association. Rejects direct deletion while parent exists and pass-only truncation. Retains parent cascade where the parent may be deleted. |

Catalog inspection shows the configured application connection owns bookings, booking_settings and booking_passcodes and has CREATEROLE. Owner DDL can defeat triggers. Treat that login as privileged, never a restricted runtime writer. Legacy operations remain possible before cutover. The fixture switches session authorization to a synthetic unprivileged login fitpod_booking_v4 with restricted booking column updates, SELECT on the required operational data, UPDATE(id) on singleton settings for the row lock, and EXECUTE on issue_booking. The fixture additionally grants list and transaction permissions for participants, wallets, payments and pass issuance. Consult the fixture for the precise test grants. Direct INSERT is denied. PUBLIC has no issuance permission. The security definer uses pg_catalog search path and qualified tables. Never grant role membership, table ownership, schema creation, DDL or arbitrary booking writes to the runtime login. The fixture grants are insufficient for a full application deployment. Existing shared pool usage across payments, booking, jobs and other modules needs a separately qualified grants and connection plan.

## Mode and rollback

Pre-migration, additive without baseline and baseline without completed A12 remain in legacy operation. Neither installation nor event insertion changes mode. A future independent controlled cutover must drain existing writers, isolate the owner, validate history, verify all grants, clients and code versions and protect related group tables. There is no runtime activation endpoint. Only the verified local test replaces the mode function. Do not revert mode, reuse privileged credentials or restore incompatible code after issuing terms. Legacy inserts and updates fail under simulated activation. No downgrade migration is provided.

The primitive locks booking_settings for share and the chosen pod, captures clock_timestamp(), checks the committed head, revision continuity, future records and supplied policy terms, then writes snapshots, hold and evidence in a single INSERT. It checks latest non-cancelled chain heads by activation and revision, separating request and workout dates. It does not replace the full timeline validator or pod and availability revalidation. Caller must lock settings before pod and keep the transaction open. A head mismatch blocks issuance. Status-only expiry remains possible on existing evidence without rereading a broken timeline. Do not treat that as qualification of payment processing during an outage.

## Confirmation lifecycle

Solo wallet, shared wallet and PayHere issue with the database default now() in the confirmation transaction. PayHere checks existing evidence and group settlement creates one shared pass. Unique booking_id limits duplicates. Recovery reads the issued encrypted material. Revocation changes status. Validity uses the original start and end, independently of cancellation time. No production hard-delete, replacement, key reset through reissue, or retention job was found in the inspected repository. Fixture cleanup is not a production retention policy. The shared FK uses ON DELETE CASCADE, reproduced explicitly in the synthetic schema. No new restrictions on ciphertext updates, validity or status are introduced. Missing historical evidence remains unresolved. The guard cannot certify pre-migration timestamps.

## Qualification limits

The synthetic database test verifies immediate six-minute hold and scheduled twenty-minute buffer replay with the production resolver, invalid terms and head rejection, immutable decisions, legacy inserts before mode change, mixed-login rejection, status expiry, no revival, revocation, duplicate issuance, reassignment, deletion and parent cascade. SQL publication is disabled again immediately after fixture seeding. Application publication stays disabled. Cluster m02_53e5b0ef57fd8296 used PostgreSQL 18.3 on 127.0.0.1 port 55094 and passed the teardown assertion.

The later service runs below extend this primitive test. Active credential provisioning, full production grants, authenticated callbacks under a production restricted login and operational rollback are unqualified. The previous audit preservation and lock matrices still apply. A12, historical confirmation and occupancy evidence, legacy group reconciliation, thirteen pending PayHere records, and five guarded Neon suites remain deferred.
