# Phase 12.3 — Booking refund architecture

## Policy checkpoint

Approved explicitly for Phase 12.3 local implementation. Wallet-funded refunds return to the paying Wallet. Eligible card-funded refunds go through PayHere to the original payment method. Eligible group refunds follow captured participant payments. Eligibility, amount calculations and historical refunds stay intact. Unpaid cancellation produces no refund. Failed or uncertain card refunds never trigger automatic Wallet credit.

## Previous cancellation and financial evidence

`backend/src/modules/booking/services/paidBookingCancellationService.js` authorizes the booking owner, requires a confirmed and fully paid Booking, evaluates the stored cancellation window from confirmation evidence, locks the pod, booking and passcode and checks the deadline again in the write. Funding must reconcile to the exact total in integer cents. A Wallet payment needs the matching debit. A PayHere payment needs a gateway ID and evidence it confirmed the booking alongside the passcode. Pending card attempts block cancellation under this path. The service updates cancellation, revokes passcodes, records applicable isolated access revocation intent and calls `creditCancelledBookingPayments` in one transaction. Failure rolls back all these changes.

`backend/src/modules/payments/repositories/paidBookingRefundRepository.js` accepts WALLET and PAYHERE funding. It locks each payer's Wallet, updates the balance, inserts CREDIT with a Booking reference, then inserts a `booking_payment_refunds` row linking the original payment and ledger credit. Replay revalidates existing evidence. This is the exact path that currently credits Wallet for card-funded cancellation. The refund uses the full eligible captured amount. A debit eligibility rule for an inactive Wallet does not by itself prohibit an eligible refund credit. Fully funded Wallet groups refund each original payer. Existing checkout rejects new group card payments. A historical single organizer card payment, where valid under the existing funding rules, remains tied to that original organizer. Pending, partially accepted groups in the current all-or-nothing Wallet workflow do not represent completed debits. A record with partially captured money does not qualify as fully paid cancellation and needs reviewed handling. No new mixed or group card methods are proposed.

The 20261210 paid refund migration requires a Wallet transaction foreign key, a unique refund per original payment, a unique linked ledger row and destination FITPOD_WALLET. There is no gateway refund number, processing state or retry timestamp. The existing receipt and historical payment fingerprints should retain their meaning. Do not alter shared payments, historical confirmation records or the publication guard.

## Café precedent and provider limits

`backend/migrations/20261230_cafe_card_refunds.sql` gives Café a separate one-row-per-payment lifecycle with request and check times and a unique optional refund number. Café validates matching paid order finance, original payment, merchant reference and amount. The worker claims with a row lock, checks Retrieval outside the transaction, persists pending before submission and never automatically submits again after that claim. It records processed only when Retrieval reports REFUNDED. Customer-facing state is projected from the refund record.

PayHere documents a refund operation using the original payment ID and describes partial refunds with an amount. Merchant entitlement and authoritative verification of any partial amount are unqualified for Booking. The current eligible Booking rule refunds the full funded amount, so no new partial-refund calculation or partial gateway workflow is necessary for that rule. If partial refunds become required, hold that path until amount-level retrieval evidence and the approved policy support it. [PayHere Refund API](https://support.payhere.lk/api-&-mobile-sdk/refund-api)

After approval, extract shared gateway transport and verified retrieval/refund handling from the Wallet and Café implementations where behavior matches, including explicit Sandbox scope, timeouts and redirect protection. Keep Booking and Café authorization and repositories independent. No external PayHere requests were made.

## Proposed data model and transitions

After approval, review a dedicated `booking_card_refunds` table keyed by original payment ID. Preserve original payment status, and use immutable refundable amount and currency, refund state, unique optional gateway refund reference, request time, last check time and a guarded submission claim. Derive ownership and Booking ID from the original payment. Enforce a successful verified BOOKING/PAYHERE payment with matching payer and cancelled Booking through narrowly granted routines that operate on a locked original payment. Prevent both a historical Wallet receipt and a card obligation for the same payment. Use a consistent lock order with the existing Wallet refund path. The existing Wallet table remains exclusively a Wallet ledger receipt and Café retains its own table.

A restricted worker should claim and reconcile one obligation through narrowly scoped operations. Permit no deletes, generic financial status updates, Wallet credits, user-record reads or access changes. Owner review must cover function ownership, fixed search paths, runtime grants and an isolated migration, rollback and evidence retention plan. Disable submission and preserve recorded obligations on rollback. No executable migration or schema change is included before approval.

| Evidence | Proposed transition |
|---|---|
| Eligible cancellation with verified captured card funding | Atomically cancel Booking, revoke access and insert REFUND_REQUESTED. Wallet balance stays unchanged |
| Retrieval matches the original capture and the durable submission claim is acquired | Persist REFUND_PENDING before external submission |
| Submission times out or returns an ambiguous result | Preserve pending with review indication. Resume retrieval only |
| Authoritative matching refund is in progress | REFUND_PROCESSING |
| Authoritative refund matches the original payment and amount | REFUND_PROCESSED and verified refund reference when available |
| Definitive gateway refusal | REFUND_FAILED, with customer-safe status and operator review |
| Unknown, conflicting or reversed evidence | Keep durable review. No new submission or restoration of access |

Phase 12.2 verified capture handling and its late-payment review remain the entry boundary. A verified late capture must not start this refund path without separate approved eligibility rules. After cancellation, access stays revoked regardless of gateway availability.

## Presentation and testing scope

Current Web BookingDetails and payment receipt models and Mobile BookingDetailsScreen and booking receipt models show Wallet refund evidence. The existing Admin payment repository reads linked Booking refund evidence. After approval add sanitized destination, amount and lifecycle fields to those views and to the existing read-only Admin projection. Keep original payment status separate. Show the gateway refund reference to authorized staff only where approved. Keep customer ownership, group payer scope and Admin RBAC. No new admin mutation.

Local implementation adds the card destination, request status and verified completion to Booking Details and receipts on Web and Mobile. The existing read-only Admin payment detail shows the card refund amount, destination, status and gateway reference where the projection is readable. The separate Booking cancellation result carries an explicit refund state. Existing Wallet receipts keep their original fields. No new Admin action was added.

## Baseline regression check

65 existing backend tests passed with zero failures or skips. This run used mocked gateway behavior and disposable PostgreSQL and covered Booking callback settlement, Booking cancellation, Café payments, refund Sandbox launch guards, Wallet lifecycle, Admin payment and the isolated Smart Access worker. Git whitespace checks passed and the index remained empty. The complete restricted enforcement suite, Web build and Mobile checks were last verified in Phase 12.2.1. No tests here implement or qualify the proposed policy.

## Implementation and deployment boundary

SQL proposal `backend/database/proposals/booking_card_refunds.sql` adds the normalized obligation, eligibility and transition checks and the restricted worker view. Reuse the existing Booking runtime and provision `fitpod_booking_refund_worker` as a dedicated identity with no inherited customer or financial writer privileges. Review the existing table ACL and negative permissions before installing. Installation requires database-owner approval. To verify locally, run `backend/tests/payhereSettlement.postgres.test.js` with the existing disposable PostgreSQL configuration and the Neon regression flag disabled. Verify one obligation per payment and no Wallet ledger or balance change. Check that worker access to users, Wallet updates and deletes is rejected.

At present the worker is explicitly invoked in a test environment against a loopback database and takes an injected gateway. There is no normal startup or scheduled refund job. It records a single committed submission marker, then can only retrieve and reconcile on restart. Uncertain responses set a durable review flag visible in the Admin detail. The Sandbox adapter shares the Wallet merchant OAuth transport and requires Sandbox scope. No external adapter was invoked. If merchant capabilities cannot independently confirm the agreed full captured amount, keep the request unresolved for manual review. A matching refund state is required before recording completion. A negative submission response alone does not establish failure. Refund execution has no Wallet fallback.

Prevent new card refund processing by leaving the worker unwired. If installed in an approved future environment, pause submission and have the owner revoke the refund worker role's update grants and Booking role's insert grant while retaining read access and existing obligations. Verify the card cancellation availability check fails closed. Preserve all payment, refund, ledger and access evidence. No DDL was applied to Neon.

Changed backend files include the cancellation service, Booking card refund repository, isolated worker and Sandbox gateway adapter, Wallet merchant transport and Admin payment repository. The Web and Mobile changes are limited to Booking cancellation, details and receipt projections, plus the existing Admin payment detail. Tests exercise the disposable SQL and the authorized customer presentation.

## Implementation verification

| Run | Result |
|---|---:|
| Selected backend regression | 78 passed |
| Final focused backend rerun with disposable SQL, restricted cancellation and worker, and Admin tests | 35 passed, overlaps the selected regression |
| Opt-in restricted Booking enforcement | 1 passed |
| Customer Web | 317 passed |
| Final Customer Mobile | 146 passed |

The final listed runs had zero failures and skips. The first Mobile run failed an older copy assertion. The final run checks the Wallet text and original-payment-method card text independently. Web build, targeted ESLint of the edited Web sources, changed Mobile syntax and Git whitespace checks passed. The earlier Phase 12.2.1 result of 582 stays historical.

The disposable fixture verified the absent-schema failure path, atomic cancellation and passcode revocation, a duplicate request returning the existing record, unchanged Wallet and ledger snapshots, concurrent worker claims producing one submission, restart after a simulated timeout, durable review visibility, mismatch rejection and confirmed success and failure through mocked Retrieval. Direct worker attempts to read users, delete refunds or update Wallet balances were rejected. The terminal-state trigger blocked resetting a processed refund. The ordinary restricted regression continued to cover Wallet and group settlement. No group card payment method was introduced. The guarded integration suite that depends on the separately configured shared database was not run.

Phase 12.4 is GO for further isolated acceptance only after approval. Shared Neon, production and external refund execution remain NO-GO. Merchant entitlement, exact gateway status and amount semantics, callback observation and device acceptance remain open. The worker still needs approved scheduling and operational ownership. Booking payment history has no separate card refund event stream in this phase. Details and receipts show the authoritative status.

## Completion and decision

| Requirement | Assessment |
|---|---|
| BP1 Refund Booking Payment | Partial |
| BP2 Pay for Booking | Partial |
| BP3 Calculate Participant Payment Share | Complete |
| BP4 Deduct Booking Payment | Complete |
| BP5 Pay Individual Booking Share | Partial |
| BP6 View Booking Payment Details | Partial |
| BP7 Validate Wallet Balance | Complete |
| BP8 Complete Booking Payment | Partial |
| BP9 Track Participant Payment Status | Complete |
| BP10 View Booking Payment History | Partial |

Booking Payment Management remains 70%. BP1 stays partial until merchant capability, authoritative external refund evidence and operational handling are qualified. Both Wallet Sandbox attempts remain unused.
