# Phase 12.1 — Booking Payment Management audit

## Executive summary

Audited Rojitha at 86413cb, five commits ahead of the recorded upstream. Booking Wallet debit and group consent are implemented. The highest priority gap is that Booking PayHere confirmation relies on signed notification fields without independent Payment Retrieval verification. A late capture can leave a successful payment record alongside an expired or cancelled booking. The record is retained, but the Booking path does not provide Wallet's equivalent review and recovery controls. Booking cancellation currently credits FitPod Wallet even for eligible card-funded bookings. Changing the refund destination requires a policy decision.

Scope comes from the ten original requirements in the audit brief and the prior Module 03 completion audit. The Booking handoff describes proposed routes at its publication date. Current web payment views and routing supersede that historical delivery status. Group Booking documentation establishes a Wallet consent and settlement contract. No supplied requirement establishes that individual participants must be offered PayHere. The previous 85% is the historical comparison supplied with the brief.

## Requirements

Customer is the actor for BP1–BP10. PayHere supplies gateway evidence for card initiation, completion and reconciliation. The scheduler advances supported group workflows. Admin has read-only evidence access. Scores use one point for complete and half for partial. External evidence is unavailable across Booking card scenarios in this audit.

| Requirement | Backend and database evidence | Customer Web and Mobile evidence | Acceptance and gap | Result |
|---|---|---|---|---|
| BP1 Refund Booking Payment | Paid cancellation service, booking_payment_refunds and linked Wallet CREDIT | Booking Details cancellation and receipt paths, native PaidBookingCancellation | Existing policy and isolated refund evidence. Card-funded cancellation returns Wallet value and external card handling remains unqualified | PARTIAL |
| BP2 Pay for Booking | Booking price/hold and Wallet and PayHere initiation paths | BookingPayment and native useBookingPayment support methods and pending states | Wallet exercised in fixtures. Card authorization, callback and device qualification pending | PARTIAL |
| BP3 Calculate Participant Payment Share | bookingRepository and twoRoundGroupRepository use integer cents and stored split_amount and recalculate on round changes | Group screens display backend amounts and fresh consent | Group tests exercise shares and consent. No external gateway dependency | COMPLETE |
| BP4 Deduct Booking Payment | Wallet repository and group workflow use locked transactions with linked deductions | Both clients submit authorized payment instructions | Debit and ledger rollback exercised in isolation. External card settlement scored under BP8 | COMPLETE |
| BP5 Pay Individual Booking Share | Invitation acceptance binds participant, round and amount. Group settlement debits in one transaction | Invitation screens authorize the viewer's share | Implemented as authorization for collective Wallet settlement. End-to-end participant funding and recovery on both clients remain to qualify | PARTIAL |
| BP6 View Booking Payment Details | Owner-scoped Booking, payment and transaction evidence | PaymentReceipt and BookingReceiptScreen | Supported paid and refund receipt display. Pending, conflicting and late card evidence lacks equivalent end-to-end detail | PARTIAL |
| BP7 Validate Wallet Balance | Server balance and lifecycle predicates in individual and group financial operations | Both clients surface Wallet availability and insufficient funds | Isolated enforcement and balance validation. Hosted lifecycle activation is separate | COMPLETE |
| BP8 Complete Booking Payment | Wallet transaction, Booking confirmation and passcode commit together. Card callback handled in bookingPayhereRepository | Clients read backend confirmation | Independent card verification, durable review and recovery missing. Sandbox unqualified | PARTIAL |
| BP9 Track Participant Payment Status | booking_participants.status and workflow state are persisted | Group details and invitation status derive from backend | Consent and funding transitions distinguish partial and confirmed states in isolation | COMPLETE |
| BP10 View Booking Payment History | Wallet and Booking history reads combine ledger and supported card evidence | Web PaymentHistory and native WalletHistoryScreen with booking filters | Latest-window coverage, missing operational evidence and interrupted/account lifecycle qualification limit acceptance | PARTIAL |

**70%** under this evidence threshold, 4 complete and 6 partial. The 15 percentage point reduction from 85% reflects stricter qualification of recovery, card settlement and client evidence. This audit found no regression by comparing two equivalent test baselines.

## Database and settlement

Key sources are backend/src/modules/booking/repositories/{bookingRepository,bookingPayhereRepository,groupWalletWorkflowRepository,twoRoundGroupRepository}.js, backend/src/modules/payments/repositories/walletRepository.js and backend/src/modules/booking/services/paidBookingCancellationService.js.

Shared payments relate booking_id to bookings and customer_id to customer_profiles, and distinguish BOOKING by payment_type and Wallet versus PayHere by payment_gateway. The consolidated schema uses request_key and cancelled_at without adding a Booking-specific cancellation column. Reference uniqueness and request replay are separate controls. wallet_transactions links debits and credits to financial evidence and wallets. Group booking_participants retains split_amount, status and participant association. Authorization terms and request fingerprints are managed in the group workflow. The refund migration 20261210_paid_booking_refunds.sql preserves the original payment and independently makes original_payment_id and wallet_transaction_id unique, with Booking and customer foreign keys and LKR Wallet destination checks.

Review backend/migrations/20261229_02_payment_cutover.sql for historical retirement fingerprints and backend/src/shared/db/bookingPools.js for runtime and publisher identities, branch pinning and booking_publication_disabled trigger validation. Local source and disposable fixtures establish intended protections. No fresh Neon catalog, effective privileges, trigger state or deployment compatibility was verified here.

### Individual flow

The Booking repository calculates the price from the configured slot and duration, persists the hold and supplies the authoritative amount. Wallet settlement validates customer and hold, checks available funds, commits the linked debit and payment, and confirms the booking. PayHere initiation creates or reuses a scoped pending attempt and signs checkout fields. Merchant return and native SDK results trigger verification reads. The booking service checks the notification signature and looks up the stored merchant order. The repository verifies amount and LKR, serializes against Booking and payment rows and commits confirmation and passcode together.

Booking's callback accepts the success status without a separate Retrieval authentication step. In the notification hash, payment_id is absent. The repository can store a null payment ID and its already-processed branch does not compare a new gateway ID. Database uniqueness still prevents reusing a conflicting non-null gateway reference where installed. Non-success handling maps nonzero statuses other than success into FAILED for pending attempts and leaves a processed payment unchanged. This does not provide separate reversal evidence. Late success retains financial evidence and does not revive the hold. No Booking-scoped review queue or explicit safe retrieval tool equivalent to Wallet recover was found. A transaction rollback after external capture can therefore depend on callback redelivery to become visible locally.

### Group flow and cancellation

The group handoff in web-app/docs/group-booking.md documents exact first-round and recalculated second-round consent. The repository allocates integer cents, validates positive shares and checks consent against stored terms. Round changes invalidate previous approval. A pending or partially accepted group stays unpaid while invitations are unresolved. Once eligible, a transaction locks the booking and funds, verifies all accepted shares, posts debits and marks participants paid. Concurrent and repeated attempts rely on locking, conditional transitions and replay detection. Insufficient funds or an inactive participant Wallet can prevent settlement. There is no manual participant charge or indicated requirement for group card payment.

Paid cancellation authorizes the caller and checks eligibility and funding before creating linked refunds and revoking access. A group refund follows verified original participant obligations. Cancelling an unpaid invitation workflow does not imply successful participant debits. There is no established external original-card refund for Booking. Keep the current destination and eligibility policy until owners decide on original-method refunds, partial funding, late capture treatment and reversal disputes. Actual Café card refund evidence does not qualify Booking.

### Wallet lifecycle and access

Isolated lifecycle mode gates new debits with active Wallet checks. Refund and retained financial evidence remain separate from activation. Do not infer that deployed Neon enforces the proposed lifecycle rules. Recheck concurrent deactivation versus debit, pending authorization and reactivation with the actual restricted role set before deployment.

Booking passcode creation is inside the eligible confirmation transaction. Pending and partially consented bookings cannot authorize usable access. Replayed settlement should not issue a second credential. Cancellation retains financial and encrypted passcode evidence and revokes access. The isolated integration calls access provisioning and revocation intent helpers. A mock provider worker operates separately from the financial transaction. Physical Tuya is outside Booking settlement and remains unqualified. See backend/docs/phase-09-5-isolated-access.md and phase-09-7-2-final-passcode-acceptance.md.

## Client and Admin assessment

Web implements wallet/card checkout, an owned receipt, linked activity and bounded pending polling in features/payment. Mobile has its own bookingPaymentApi, useBookingPayment, BookingReceiptScreen and WalletHistoryScreen. It recovers a known pending PayHere order from stored hold context and checks the backend after SDK return. Wallet availability must remain distinct from a zero balance. History is bounded and may omit late disputes or older attempts. Current source and historical checks support the basic implementations. A complete connected matrix for refresh, network interruption, process restart, foreground, account switch, expiry and foreign references across both channels remains open. Earlier Android access acceptance is separate from card checkout qualification.

The existing Admin repository filters BOOKING, searches by customer and references, projects the booking ID and aggregates refunds by original payment. Read-only RBAC and the evidence view have isolated tests in the Phase 11.3–11.5 work. Booking-specific gateway conflicts, late capture and reversal review are not reliably represented by the current Booking write path. Extend the existing Admin projection only if new approved evidence needs display.

## Regression evidence

New runs passed 103 backend tests with mocked gateway and disposable PostgreSQL coverage, 90 targeted Web tests and 145 Mobile tests. Total 338 passed with zero failures or skips. Backend coverage includes Booking PayHere and cancellation, group workflows, Wallet lifecycle, Admin evidence, customer sessions and Smart Access worker behavior. No new connected browser, Android or external gateway acceptance run. Historical evidence remains separate, including 747 Phase 11.4 tests, 25 Phase 11.5.1 tests and the existing connected Wallet acceptance. Git whitespace check passed and the index remained empty. Only this audit document was added during Phase 12.1.

## Roadmap and gates

1. Phase 12.2 should first agree the authoritative Booking card contract and tests. Independently verify merchant, order, exact amount, currency, gateway identity and status, and preserve durable late and conflicting evidence. Design scoped recovery and keep network calls outside database transactions. Require financial-owner decisions for late captures, dispute and reversal handling, and card refund destination. Local work can use disposable PostgreSQL and mocked responses through the OAuth blocker.
2. Expand the Booking-specific isolation tests for concurrent group consent and deactivation, partial and full cancellation, transaction rollback after external capture and duplicate responses. Add missing client details and Admin review projection only where the evidence contract warrants it.
3. Qualify connected Web and Android with an approved isolated target, then PayHere Sandbox after OAuth, Retrieval, merchant identities and callback isolation are proven. Compare payment, booking, ledger, access and refund snapshots before considering deployment.

Backend and both customer clients have implementation coverage with the gaps above. Admin is implemented in its read-only scope. Isolated acceptance is partial. Physical device and Booking gateway qualification are pending. **Phase 12.2 GO for local work after approval. Shared Neon and production NO-GO.** Both Wallet Sandbox attempts remain unused.
