# Phase 10.3 — Wallet lifecycle database architecture and policy

**GO for review and planning of Phase 10.4. NO-GO for Neon execution or enabling transitions.** Wallet Management remains 66.7% under Phase 10.2 scoring (customer 87.5%, Admin 50%). Rojitha at 86413cb, five unpublished commits and 55 pre-existing status entries. Reviewed phase-10-1-wallet-management-audit.md and phase-10-2-admin-wallet-readonly.md. The proposals have disposable-only guards. No application integration, mutation route, control or production deployment is included.

## Existing schema and evidence

Restricted fitpod_shared_runtime, certificate-verified connection and read-only transactions ending in rollback. Catalog checks covered pg_attribute, pg_attrdef, pg_constraint, pg_indexes, pg_trigger, pg_class, pg_depend, pg_proc, pg_views and effective privileges. No live customer or financial rows were needed. Repository migration files describe history, not proof of which scripts were executed on the service.

| public.wallets column | Deployed definition |
| --- | --- |
| id | uuid NOT NULL DEFAULT gen_random_uuid(), primary key |
| customer_id | uuid NOT NULL UNIQUE REFERENCES customer_profiles(id) |
| balance | numeric(12,2) NOT NULL DEFAULT 0 CHECK (balance >= 0) |
| created_at | timestamptz NOT NULL DEFAULT now() |
| updated_at | timestamptz NOT NULL DEFAULT now() |

Ordinary relation, RLS and forced RLS off. Only wallets_pkey and wallets_customer_id_key unique btrees. Four internal referential triggers and no user trigger observed. wallet_transactions.wallet_id references wallets.id without cascading deletion. No blanket protection against a privileged owner changing a row. Retention relies on FKs, restricted roles and operation-specific evidence. Existing payment lifecycle trigger, immutable confirmation rules, refund links and unique request/settlement constraints remain separate. See the Phase 10.1 deployed inventory and migrations 20261202_backfill_customer_wallets, 20261206_group_wallet_workflows, 20261211_allow_wallet_refund_credits, 20261227_cafe_payments, 20261229_02_payment_cutover and 20261230_cafe_card_refunds.

### Dependency assessment

- Catalog dependencies include cafe_order_finance, defaults, keys and the Wallet composite type. The finance view joins Wallet IDs and compares customer ownership. It does not project a Wallet row. public.cafe_wallet_entry writes named fields. The deployed function is SECURITY DEFINER. Source migrations plus database/cafe/04-permissions.sql define the restricted boundary.
- public.m026_sandbox_payment_disposition joins wallets for identity matching. public.m026_retired_ids serializes wallet_transactions. Those ledger rows do not change during expansion. No whole-wallet fingerprint found in those definitions. No replacement Booking function proposed. A whole-wallet JSON value **will change** even for existing rows. controllers/walletController.js:60 deliberately reads to_jsonb(w)->>'status', so customer clients can start showing ACTIVE on expansion. Coordinate this visible change before deployment. The Admin projection is explicit.
- Inventory cannot rule out off-repo SELECT *, positional decoding, cached plans, CDC, dynamic SQL or external hashes. Recheck consumer contracts, recycle affected prepared connections and compare existing retirement results and financial fingerprints in approved staging. Do not recalculate or overwrite historical evidence. Fingerprint only original Wallet fields when comparing versions.

## Proposal and recovery

Review files under backend/database/proposals/wallet/ in this order. They are excluded from the application migration path. Each requires the postgres fixture database and fitpod_fixture session on loopback with no Neon branch setting. Run the test harness only. No production-ready execution command is authorized.

1. 01_preflight.sql runs read-only. Check the five-column shape, non-null constraints, keys, balance check, incoming FK, triggers, inheritance, RLS and broad runtime privileges. Inspect reported dependencies. Review defaults, index list, role memberships, function sources and downstream readers separately against the baseline above.
2. 02_expand.sql serializes the check and DDL under ACCESS EXCLUSIVE, limits lock wait to two seconds and individual statements to fifteen seconds, then verifies before commit. It intentionally rejects a second expansion. Exact change:

```sql
ALTER TABLE public.wallets
  ADD COLUMN status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  ADD CONSTRAINT wallets_status_check CHECK (status IN ('ACTIVE','INACTIVE'));
```

3. 03_verify.sql is an immediate post-expansion read-only check. Verify all existing rows are ACTIVE, the column type, default, nullability, validated constraint and lack of runtime status writes. Inspect the printed constraint definition for exactly the two approved literals. Compare original five fields, counts, ledger evidence, ownership, finance view, grants and new-row default. Any discrepancy stops rollout. The all-active check is inappropriate once legitimate transitions exist.
4. 04_rehearse_recovery.sql is a disposable dry run ending in ROLLBACK. It refuses inactive rows and transition evidence, rehearses DROP COLUMN with RESTRICT, and checks the original shape. Never run this on a shared target. On an aborted expansion issue ROLLBACK. After commit keep the column and leave transitions disabled. Once inactive wallets exist, keep all enforcement running and suspend new administrative transitions only. Never roll back to a writer that ignores inactivity. Preserve refunds, callbacks and audit evidence. Require an owner-approved forward fix.

No status index, second Wallet table, lifecycle field on payments, new role or grant. The check may scan the table while reads and writes wait. Measure lock duration on representative staging data and schedule a quiet window with no long transactions. A future owner-reviewed deployment package must explicitly bind the intended environment, validate privileges and dependencies again and include tested verification. Do not remove the fixture guards in place.

## Audit design and permissions

Generic public.audit_logs has a UUID primary key, nullable staff_id FK with ON DELETE SET NULL, action limited to LOGIN/CREATE/UPDATE/DELETE, target_entity varchar(100), details text and created_at timestamptz. No user trigger was found to enforce structured details. Existing fitpod_admin_lifecycle_audit is specific to administrator accounts and restricts actions and reasons (database/proposals/admin_system_lifecycle.sql:44–56). Setup, dual approval and Staff audit tables also serve other subjects.

Prefer reusing audit_logs. Use action UPDATE, target_entity wallet.status, server-validated UUID correlation as id, verified staff profile as staff_id, database clock, and versioned canonical JSON text with immutable actor user/profile UUIDs, wallet UUID, previous and new status and an approved bounded reason code. Preserve actor identity despite FK clearing. No balances, free-form secrets or session material. Never change existing audit rows. Verify downstream readers can handle this target and restrict visibility to authorized reviewers. A generic text column cannot itself guarantee this contract. Before activation require proof of append-only runtime permissions, trusted actor binding, correlation namespace and retention. If those fail, seek separate review of one typed append-only transition relation with correlation UUID primary key, wallet FK, immutable actor UUID, constrained distinct old/new states, reason and database timestamp. No such table is proposed for execution now.

Future operation only: verify live SUPER_ADMIN, admin.wallets.update and current session, apply existing mutation protections. Retain admin.wallets.read for lookup. Never trust a client actor ID. Lock one Wallet row, validate expected state and freshness, compare correlation against prior event under lock, return the prior result only for an exact replay and reject conflicting reuse. A same-state request is a no-op. Require a fresh transition version from audit history to reject stale retries after a later reversal, including retries of no-ops. Change only status, insert exactly one event and commit together. An audit failure rolls back the status. Never adjust balance or manufacture ledger entries. Use audit time for transition history and leave financial updated_at semantics unchanged pending owner decision.

- Observed table SELECT for fitpod_shared_runtime, fitpod_booking_v4 and fitpod_cafe_ledger. Each has INSERT(customer_id,balance). Only the latter two have UPDATE(balance,updated_at). No table-wide INSERT or UPDATE on wallets for these roles. No observed fitpod role with Wallet DELETE/TRUNCATE or general audit_logs UPDATE/DELETE/TRUNCATE. No status writes arise from the column grants. Table SELECT includes the new status automatically.
- Keep fitpod_cafe_runtime behind cafe_wallet_entry. No need for publisher, customer or Admin UI direct status writes. Never grant general UPDATE. Future protected writer should have EXECUTE only on a reviewed, fixed-search-path SECURITY DEFINER operation, PUBLIC revoked, isolated from shared logins. Its non-login owner needs schema usage, SELECT(id,status), UPDATE(status), narrowly scoped actor validation, audit INSERT on specified columns and restricted event lookup for replay. Do not grant balance, payment, ledger or audit mutation rights beyond insertion. Review effective inherited and function rights, session binding and request logging with security owners first.

## Policy for approval

Original W6 and W7 require activation and deactivation. The following rules define proposed financial behavior. No rule here is enforced by the expansion alone.

| Operation | ACTIVE | INACTIVE |
| --- | --- | --- |
| Authorized reads | Balance, details and history | Same access, explain restrictions |
| New top-up | Existing validation | Deny before creating a payment or handing off checkout |
| New Wallet debit | Existing individual, group and Café rules | Deny, including an entire unsettled group batch if a charged member is inactive |
| Refund to Wallet | Existing eligibility and amounts | Allow the same eligible credits exactly once, retain inactivity |
| Direct card and card refunds | Existing rules | Unchanged solely by Wallet state |
| Already launched external payment | Verify normally | Continue authoritative callback or reconciliation, preserve money and evidence |
| Booking, Café order, access credential | Existing lifecycle | No automatic cancellation, refund or revocation |
| Reactivation | Same-state no-op | Change status only, retain the actual current balance including intervening credits |

Linearization proposal: if a local debit holds the wallet lock and commits first, retain it. If deactivation commits first, block the next debit. Group consent or an estimate alone is not settlement. Require explicit finance and Booking decisions on unconsumed prior authorizations, missed deadlines and alternative funding. A pending external order can still be captured after the freeze. Maintain status checks and verified settlement. Do not hand out a fresh checkout for an old key while frozen without an agreed policy. A missing wallet is distinct from INACTIVE. Review missing-row credit upserts and historical repair before rollout to avoid accidentally re-enabling a restricted owner.

## Financial writer inventory and enforcement points

Paths below are under backend/src/modules unless prefixed otherwise. Shared = fitpod_shared_runtime, Booking = fitpod_booking_v4, Café = fitpod_cafe_runtime with financial function owner fitpod_cafe_ledger. WR = payments/repositories/walletRepository.js. The table distinguishes current locking from required changes.

| Source and purpose | Current role, transaction, locks and replay | Phase 10.4 action and race outcome |
| --- | --- | --- |
| customer-identity/services/customerProvisioning.js:2–36 provisionCustomer, password or verified registration | Shared, caller transaction inserts users, customer_profiles and zero balance with named columns. Unique ownership prevents two wallets. | Default ACTIVE for a new profile. Never initialize an existing row again. |
| payments/controllers/walletController.js createTopup → WR:133–181 findPendingTopup/createTopup | Booking inserts TOPUP payments. Unique customer/request_key, conflict read and amount/platform match. Normal path uses direct statements. Simple LAN uses transaction and customer advisory lock plus pending reuse. | Serialize admission with status in one transaction on all paths. Preserve original key lookup, separate read-only reconciliation from launch and do not create a second attempt. Consistent advisory/row lock order. |
| walletController.js:193–219 getTopupStatus, :234–300 createPayhereNotify → WR:271–318 markTopupPaid | Status reads use Shared. Callback verifies gateway, amount and currency. Booking transaction updates PENDING payment, upserts wallet balance and inserts TOPUP ledger row. Payment update and conflict locks prevent repeat credit. | No ACTIVE predicate on an already verified credit. Preserve inactive state. Keep payment-before-wallet ordering when reconciling and avoid inverse payment locks during admission. No network calls while locked. |
| WR:322–342 markTopupStatus and public.finish_unsuccessful_topup | Booking records unsuccessful pending attempts using a restricted function or legacy conditional update. No balance write. Status lookup and history are reads. | Preserve terminal evidence. **Existing gap**: markTopupPaid returns credited false for any nonpending row. The callback acknowledges it. Separate true success replay from verified money after failure or cancellation. Require durable exception handling, authoritative comparison and operator escalation for mismatches before rollout. Never silently lose funds or retry a charge. No independent top-up recovery worker established by this review. |
| booking/repositories/bookingRepository.js:436–510 payBookingWithWallet → WR:6–27 recordBookingDebit | Booking BEGIN, booking and wallet row locks, ownership, pending-card and balance checks, conditional decrement, payments and wallet_transactions inserts plus booking confirmation under caller commit. State and lock prevent replay. | Recheck ACTIVE under lock and in the guarded debit. Roll back all settlement on denial. Leave direct PayHere settlement and its legacy callback dispatch untouched. |
| booking/services/groupBookingService.js:185–216, bookingRepository.js:750–753, booking/repositories/groupWalletWorkflowRepository.js:105–125 recordGroupResponse → WR:30–47 eligibility helpers | Shared reads or supplied Booking transaction. Estimates and invitation/consent terms use balances and authorization ceilings. No balance reservation. | Filter both eligibility queries, avoid leaking a friend's status, check at consent and again at final debit. Do not convert consent into a debit right after freeze. |
| groupWalletWorkflowRepository.js:224–263 settleGroupWorkflow/commitGroupPayments → WR:49–90 debitGroupBookingWallets | Booking transaction takes booking then ordered customer Wallet locks. Checks prior payments and matching ledger, rejects partial funding or replay mismatches. Calls recordBookingDebit per share. | Recognize already-complete replay first, then validate every new share before the first write. Abort entire new batch on inactive member. Preserve deadlines, authorization and exact amounts. |
| booking/services/paidBookingCancellationService.js:152–195 cancelPaidBooking → payments/repositories/paidBookingRefundRepository.js:75–126 creditCancelledBookingPayments | Booking cancellation transaction locks pod, booking, confirmation and ordered wallets. Validates funding, increases balance, inserts CREDIT and booking_payment_refunds with unique original_payment_id and wallet_transaction_id. | Preserve existing full/partial rules and credit even after freeze. Do not change access evidence or refund twice. |
| cafe/controllers/cafeOrderController.js:48 pay → cafe/repositories/cafePaymentRepository.js:157–192 initiate, wallet, resolve | Café via cafeOrderRepository.transaction. Order and stock locks, checkout key and single settlement protections. public.cafe_wallet_entry in backend/migrations/20261227_cafe_payments.sql:102–139 locks order and payment, checks amount/owner and duplicate type, conditionally debits wallets and inserts wallet_transactions. | Check inside the restricted function on debit only. Map refusal explicitly through the repository without double settlement, stock loss or promotion leakage. Keep online card branch independent. |
| cafePaymentRepository.js:80–123 rejectPaid/cancelCustomerOrder, cafeOrderRepository.js:285–303 changeStatus, cafePaymentRepository.js:197–231 notify/resolve | Customer cancellation, Staff rejection or late success run in Café order transactions. Serialized order/payment updates, duplicate ledger check and balance upsert for eligible credits. Customer paid card cancellation instead inserts cafe_card_refunds, services/cafeCardRefund.js:89 processNext handles card reconciliation separately. | Preserve eligible credits and original-method rules. Never use freeze as grounds to convert a card refund to Wallet or to reject a required refund. Preserve existing Staff/late-capture policy pending explicit review. |
| backend/migrations/20261202_backfill_customer_wallets.sql:3, backend/database/proposals/historical_customer_profile_wallet_repair.sql:76–105, backend/scripts/access-demo/install.cjs:73 | Owner-run maintenance or isolated fixture only. Missing-profile checks and unique customer key for repair, synthetic seeded balances for demo. No request-time locking guarantee. | Keep offline and owner-controlled. Never overwrite existing state, reseed or treat repair as reactivation. No Admin balance writer located. |

## Verification

| Suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Existing backend serializable fixture groups including Admin Wallet, RBAC, customer, startup, Café, PayHere settlement and access | 51 | 0 | 0 |
| Existing backend Booking, group, refunds, Wallet, Café, access, Tuya contract and development units | 167 | 0 | 0 |
| Customer Mobile Node tests | 136 | 0 | 0 |
| Web Node tests including Admin | 313 | 0 | 0 |
| New walletLifecycleProposal.postgres.test.js, parent plus seven subtests | 8 | 0 | 0 |
| Total | 675 | 0 | 0 |

Baseline rerun **667/667** on unchanged application schemas. Additional checks ran against the proposed expanded schema using the disposable staffSessionPostgres harness and synthetic cafeNeonBaseline adapted to the exact five Wallet columns. Test helper verifies local server address and private data directory before setup. Run from backend with NODE_ENV=test, FITPOD_STAFF_SESSION_PG_BIN pointing at the local PostgreSQL 18 bin directory, isolated test-only loopback database configuration and no gateway or shared credentials. Command: node --test tests/walletLifecycleProposal.postgres.test.js. Without the PostgreSQL bin setting this test skips.

- Injected error after ALTER followed by rollback restores original preflight. Rerun after success is blocked. Immediate verification, recovery rehearsal and rollback work. Recovery refuses any inactive row and later refuses retained audit evidence even after synthetic reactivation.
- Existing wallet becomes ACTIVE. Compared original Wallet fields including timestamps, balances, ledger JSON, payment rows, finance view and index count before and after. Verified NULL, lowercase, empty and unsupported values fail. Shared, Booking, Café and ledger roles cannot insert or update status or directly insert audit records.
- Actual provisionCustomer creates a zero ACTIVE Wallet. Actual recordBookingDebit and extracted top-up upsert SQL work under fixture Booking permissions. Existing Café function body with restricted definer, debit, credit, duplicate rejection and finance view passed. These synthetic operations were rolled back. The complete gateway callback flow on an expanded schema remains future work.
- Fixture-only conditional transition and audit insertion demonstrate same-state suppression and atomic failure on a duplicate correlation. No production operation created. This proves storage feasibility, not authorization or concurrent reversal safety.

Limits: the disposable fixture is representative. It does not run the complete deployed m026 cohort against production data or every production trigger. No live mutations, live payment or gateway calls, hardware operations, browser/device checks or persistent demo setup. Test counts use final Node results only.

## Phase 10.4 roadmap and approvals

1. Obtain finance and product decisions on pending external orders, late captured money, group authorization, legitimate credits to inactive or missing wallets, reactivation, dispute escalation and audit retention. Confirm Admin, security and database-owner approval of the protected operation design.
2. In isolated PostgreSQL only, test each group eligibility query, new top-up admission, individual and group debit, Café function and refund path with controlled competing transactions in both lock orders. Verify no duplicate funds, lost ledger, authorization leak, cancelled booking, stock loss or changed credential. Include pending callback after deactivation and terminal capture conflict.
3. Validate mixed-version rollout and fail closed on missing policy support. Stage schema and all writer enforcement ahead of any mutation surface. Recheck deployment dependencies, role grants and backups. Plan for a failed release with inactive rows. Obtain separate explicit approval for any actual database deployment.
4. Only after enforcement acceptance, separately design and test protected mutation and audit endpoints, customer explanations and authorized Admin controls. Keep ordinary development unchanged meanwhile.

**Stop at Phase 10.3.** No Wallet completion credit added for database preparation.
