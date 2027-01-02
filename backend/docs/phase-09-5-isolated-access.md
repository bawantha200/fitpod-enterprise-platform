# Phase 09.5 isolated Booking and Smart Access

From backend on Windows with PostgreSQL 18 installed, run in a fresh PowerShell session:

```powershell
$env:FITPOD_STAFF_SESSION_PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
node --test tests/accessWorker.postgres.test.js
```

A skipped suite is not a pass. The fixture creates a new temporary loopback cluster,
checks its directory and owner, installs proposals 01–07, uses separate temporary
SCRAM logins for Booking and the worker and shuts down the cluster on completion.
Do not run these SQL proposals against a shared database.

The harness explicitly enters isolated(port, callback) with test mode and mock
opt-in. Ordinary startup has no such scope or worker. The same transaction that
writes the confirmed booking, successful payment and encrypted pass queues
provisioning. Both group settlement paths use commitGroupPayments. Cancellation
queues revocation before refund credit. Any required write failure rolls back
the transaction. Existing disclosure policy and confirmed payment rules still apply.

A synthetic external capture is recorded outside the settlement transaction.
After a failed intent write, keep the original payment pending, correct the
fixture mapping and replay the same verified signed notification. Never open a
second checkout. This proves replay handling with an independent synthetic record.
It does not guarantee gateway redelivery or provide a production recovery queue.

The test harness owns createWorker, calls start or runOnce explicitly and awaits
stop in finally. A paused worker claims nothing. Polls do not overlap. After eight
claims on one operation, the next due check parks unresolved work and records
REVIEW_REQUIRED. Five consecutive worker errors stop polling and alert the caller.
Inspect the sanitized event and original operation identity before any operator
action. A missing mock record cannot confirm removal or authorize a new create.
Do not reset the lease or generate a replacement operation to clear an alert.

The mock loses device state when recreated. Worker replacement tests verify
safe uncertainty and escalation only. Production recovery would require durable
provider evidence, authenticated reconciliation and independently verified device
capabilities. The six digits used for existing Booking passes describe the fixture
only. No physical password length is assumed.
