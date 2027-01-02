# Phase 11.4 — Customer payment details and recovery consistency

## Scope and baseline

Rojitha at 86413cb with five unpublished commits relative to the locally recorded upstream. Existing work preserved. Read the Phase 11.1–11.3 reports and Phase 10.6 Wallet acceptance report. The historical Phase 11.3 baseline was 738 passes, with WT3 and WT8 partial. No new schema, provider call, automatic historical sweep or Admin mutation.

## Confirmed gaps and implementation

The old customer status endpoint exposed a paid label from payments.status without checking the corresponding Wallet row. History treated every posted row as successful and omitted successful payments with no ledger credit. Web could display an unconditional credit label from history. Mobile displayed separate receipt and history projections and shared a single in-flight attempt across customers. Earlier scoped recovery retried gateway unavailability but propagated even database-confirmed transaction aborts.

GET /api/wallet/topups/:orderId still accepts the merchant order or UUID request key. Existing customer authentication, financial availability and the Simple LAN pending lookup remain. The repository binds owner and payment in SQL using customer_profiles.user_id, TOPUP and PAYHERE. It requires one result, returns the same 404 for missing and foreign references, never echoes the request key and marks the response private/no-store. The order links the request without exposing its idempotency key. Legacy and consolidated request and cancellation columns are read compatibly.

The response includes paymentId, orderId, paymentReference, amount, currency, method, recordedStatus, status, verification, reviewAvailable, creditConfirmed, transactionId, createdAt, paidAt, cancelledAt and newBalance. LKR is the established product currency. No raw provider payload, internal event names, staff notes or account credentials. There is no independent failure time or provider error field to report. newBalance is the current balance at read time. Missing amounts and timestamps stay unavailable.

| Evidence | Customer behavior |
|---|---|
| Pending or unknown | Check again without creating a replacement |
| Recorded success without a corresponding credit | Awaiting credit, no success receipt |
| Matching successful payment, paid timestamp, gateway reference and exactly one same-owner TOPUP ledger entry for the same amount | Confirm the credit only when no applicable review blocks it |
| Conflicting ledger, chargeback or late-success flag | Further verification, no credit claim or automatic reopening |
| Failure or cancellation | Show recorded outcome separately from verification and available timestamps |
| Refunded or reversed | Render explicit evidence if available. No deduction or reversal is inferred from a review flag |

The Phase 11.3 view is optional for base retrieval. When present, only a review boolean is projected. When a review table exists but the restricted role cannot check its evidence, terminal outcomes stay unresolved for recovery. The recorded facts remain visible, but a paid receipt can be withheld and a further checkout can remain blocked. This is a material shared-environment limitation. Earlier catalog evidence established the restricted reader lacks raw review access. No view was installed on Neon. A legacy fixture with no review subsystem uses matched ledger evidence. No Wallet lifecycle status column is required.

## Client paths

Web adds an on-demand detail panel inside expanded top-up history, Wallet activity, and payment result or recovery notices. It uses an abortable authenticated read, owner and order checks, projected fields, retry and explicit empty/error states. The existing stored creation key and order recovery flow remains in place. A redirect or gateway reference cannot establish success.

Mobile uses the existing navigation and history expander. The Wallet recovery link uses the merchant order filter. The review screen and receipt use the same projected detail reader. Focus and foreground start a fresh read. Background and blur clear the result and invalidate older responses. The reader checks ownership before publishing. Attempt promises are keyed per account. SDK success is insufficient. Persistent storage holds attempt identity and amount only. Explicit creation retry after an uncertain transport result reuses the stored key when the backend has no matching attempt. A recovered checkout does not automatically pay for any other product.

## Operational boundaries

Phase 11.2 scoped recovery remains internal. Only an explicitly selected attempt is eligible. No recovery writes originate in customer reads. Reconciliation rechecks the authoritative gateway identity and local state, posts atomically and locks the payment. A serialization failure or deadlock can retry the full read-and-claim sequence within the existing three-attempt bound. Permission failures propagate. Late success after local failure or cancellation goes to durable review. No invented refund, second credit or reopening. Known cases remain discoverable through existing review evidence and attempt history. No general scheduler, external delivery guarantee, new review category or financial-owner resolution policy was introduced. Missing notifications, unavailable evidence, multiple gateway matches and reversal decisions still require an approved operational process. Idempotency covers the same request key and client recovery markers. It does not guarantee global exclusion for independent keys from unrelated devices.

## Files changed

- backend/src/modules/payments — controllers/walletController.js, repositories/customerTopup.js, repositories/walletHistory.js and services/walletSettlement.js
- backend/tests — payhereSettlement.postgres.test.js, walletRetrieval.test.js, fixtures/adminWalletAcceptance.js, fixtures/adminWalletEntry.jsx and fixtures/adminPaymentAcceptance.js
- web-app/src/customer/features — payment/views/PaymentHistory.jsx, wallet/models/activity.js, wallet/models/topupFields.js, wallet/views/TopupDetails.jsx, wallet/views/pages/WalletPage.jsx and wallet/viewmodels/useTopup.js
- web-app/tests — customerTopupDetails.test.js, walletActivity.test.js, walletTopup.test.js and walletTopup.browser.mjs
- customer-mobile/src — features/payments/paymentRequest.js, features/payments/walletAttempt.js, features/payments/topupDetails.js, services/paymentService.js, viewmodels/useReviewPaymentViewModel.js, viewmodels/useWalletViewModel.js, views/components/TopupDetails.js and views/screens/{PaymentSuccessScreen,ReviewPaymentScreen,WalletHistoryScreen,WalletScreen}.js
- customer-mobile/tests — topupDetails.test.cjs, mobileArchitecture.test.js and lanDevelopment.test.cjs
- backend/docs/phase-11-4-customer-payment-details-recovery.md


## Evidence from this phase

| Suite | Passes | Evidence |
|---|---:|---|
| Restricted PostgreSQL and related integration tests | 58 | Includes the final 21 Café and settlement tests, with synthetic accounts and gateway evidence |
| Backend regressions | 167 | Wallet, payment, Booking, Café, access and related service coverage |
| Authentication | 29 | Authentication and authorization regression coverage |
| Mocked retrieval | 3 | Scoped recovery, retry bounds and errors |
| Admin payment | 1 | Read-only regression |
| Wallet lifecycle and connected acceptance | 26 | Wallet restrictions and existing financial invariants |
| Connected payments | 1 | Browser, authenticated API and isolated PostgreSQL across restart |
| Customer Web project | 317 | Automated including details and recovery |
| Customer Mobile project | 145 | Automated including projection, render, focus and stale account handling |
| Total | 747 | Zero failed and zero skipped in the final selected runs |

The previous 738 are historical comparison only. Repeated runs of the same cases are counted once. The standalone mocked Chrome top-up run also passed refresh, interruption, redirect and duplicate-submission checks outside the totals. Web production build, targeted ESLint and Mobile syntax checks across 17 files passed.

Connected Chrome used synthetic fixtures. The first 320 px failure came from rendering customer content under the test desktop outlet. The harness now renders CustomerLayout with the authenticated customer profile. Customer receipt, Admin list and Admin detail each measured 0 px horizontal overflow at 320, 360, 390, 430, 768, 1024 and 1440 px. The connected test checked the payment again after service and database restart and with an inactive Wallet. It also exercised unauthorized reads and checked balance and ledger snapshots. Mobile evidence comes from automated component and lifecycle tests, including interrupted reads, focus changes, recovery from persisted state and discarding stale results. Physical OS process death and actual checkout remain unverified.

The isolated tests cover missing, expired and revoked authentication, foreign references including request keys, matching transaction links, missing credits, repeated settlement, conflicting payment identity and late evidence. With an inactive Wallet, new top-ups remain restricted while eligible previously captured funds retain their ledger evidence. Reactivation must not replay a credit. Review flags convey uncertainty and cannot authorize a balance change. Gateway responses were simulated. No external delivery or live reversal is certified.

Git whitespace checks passed. The index remained empty.

## Isolated acceptance matrix

| Requirement | Decision | Basis |
|---|---|---|
| WT1 View top-up history | Complete | Attempt history includes unsettled records within the existing history limit |
| WT2 Top up Wallet | Complete | Existing controlled request and recovery paths |
| WT3 View payment details | Complete for isolated scope | Connected Web receipt and independent Mobile field, state and lifecycle tests |
| WT4 Manage payment records | Complete for read-only scope | Existing Admin evidence and review views |
| WT5 Handle failed payment | Complete | Failed, cancelled and unresolved outcomes distinguished |
| WT6 Select top-up amount | Complete | Existing amount validation retained |
| WT7 Initiate PayHere payment | Complete for isolated scope | Existing checkout and request-key protection with simulated gateway |
| WT8 Process top-up payment | Partial | Atomic settlement and bounded scoped recovery tested. Unattended reconciliation, review access and external delivery remain open |
| WT9 Verify payment result | Complete for isolated scope | Server evidence controls credit confirmation |
| WT10 Update Wallet balance | Complete | Matching ledger entry and balance refresh, duplicate protection |

Equal weighting gives (9 + 0.5) / 10 = **95% isolated acceptance**, previously 90%. Wallet Management retains its separate 100% isolated assessment. Neither score certifies production operation.

## Decisions and next checks

- **Phase 11.5 GO for controlled acceptance after explicit approval.** No device or gateway operations were started here.
- **Shared Neon NO-GO.** Obtain owner review of narrowly scoped review visibility, verify the restricted role can distinguish clear and flagged payments, and repeat the connected tests against a representative approved environment. Keep the Admin evidence proposal undeployed until separately approved.
- **Production NO-GO.** Require gateway and device qualification, an assigned review owner, monitored reconciliation and approved handling of delayed, conflicting and reversed evidence.
- Physical Android checks should use a trusted isolated APK and synthetic accounts. Open details from history, transaction and recovery. Interrupt transport after request creation, background, foreground and restart the app. Switch accounts and expire a session during retrieval. Verify no stale data, duplicate creation or false credit. Check failed, cancelled, pending, reviewed, inactive and reactivated states and one balance refresh after settlement.
- PayHere Sandbox checks require separate approval. Verify the merchant identity, retrieval credentials and isolated public notification route. Compare signed notifications and retrieval with the same order, amount, currency and single ledger entry. Exercise delayed or missing delivery, replay, cancellation followed by late success and supported reversal evidence. Verify no repeat charge, manual credit or automatic reopening.
