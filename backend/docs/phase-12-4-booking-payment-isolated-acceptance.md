# Phase 12.4 — Booking payment isolated acceptance

## Scope

Rojitha at 86413cb with five unpublished commits. Existing changes preserved. This phase used disposable loopback PostgreSQL, synthetic identities and mocked PayHere. Group Booking remains Wallet only. No change to cancellation terms, refund amounts or refund destinations. No external gateway, Neon or physical Android operations. Wallet Sandbox attempts remain unused.

## Database and financial acceptance

- Individual Wallet tests exercised price and hold admission, eligible debit, linked financial evidence, confirmation, and cancellation with a Wallet refund. The opt-in enforcement suite exercised concurrent admissions, restricted and separated identity sessions, non-publication behavior, concurrent cancellation and expiry paths, and precisely one linked refund.
- Mocked individual card tests exercised both callbacks, merchant signature, independent Retrieval, LKR amount, exact gateway identity, repeated and concurrent delivery, failure, temporary unavailability and explicit order recovery. Unavailable, expired and conflicted cases did not grant access. Injected passcode failure rolled back confirmation while the synthetic capture remained recoverable.
- Group fixtures and enforcement tests exercised exact minor-unit splits, consent and round transitions, aggregate funding, insufficient balance, one debit per participant, original payer refunds and duplicate cancellation. Partial invitation consent does not authorize usable access or create a refund without captured money. No group card checkout was added. Actual group payment and refund history rendering was exercised with server-shaped fixtures. Coverage does not establish every combination of partial historical capture and concurrent lifecycle change.
- Card cancellation and worker tests used separate restricted Booking and refund roles. They exercised durable creation, unchanged Wallet balances and ledger, cancellation replay, access revocation, uncertain submission and restart reconciliation, a definitively failed refund and a mismatched amount. A duplicate gateway refund reference now remains in durable review across subsequent invocations. The worker can never resubmit a claimed refund. Evidence remains isolated. The existing Booking policy uses full eligible amounts, so a mismatched partial amount was rejected. Partial card refund operations are outside the supported flow.
- Wallet lifecycle and Smart Access fixture regressions passed separately. They are evidence for the covered transitions only. Unattended card refund scheduling, live reversal handling and broader connected execution remain open.

## Changes from acceptance findings

1. Web's card refund projection could trust original-method refund evidence on a Wallet receipt. Require a PayHere original payment. Web and Mobile receipt paths now require a verification timestamp before rendering a completed card refund. Both still permit historical Wallet refund evidence on an older card-funded payment. Web unit regression added.
2. The refund worker previously propagated a duplicate gateway reference error. The separate card refund proposal now retains an irreversible reference-conflict flag and blocks automatic completion of the disputed obligation. The worker maps PostgreSQL 23505 to durable review and does not resubmit. An isolated financial fixture exercises both competing references and unchanged ledgers. Resolve flagged records through an approved operator process. No shared SQL was applied.
3. The browser top-up fixture no longer matched the verified-credit contract. It now supplies a synthetic credited ledger reference. The financial validation stayed intact. The receipt browser fixture adds pending and processed original-method refund cases.
4. The first opt-in run reached teardown and reported a Windows transient EBUSY. Cleanup now checks the resolved disposable path, confirms the PID file is absent and retries only that path. The full rerun passed.
5. The connected Admin fixture now asserts the card amount, destination, gateway reference, status and review flag using a read-only projection. Its first negative assertion expected privilege denial but hit PostgreSQL read-only protection first. The fixture separately checks the missing UPDATE privilege and SQLSTATE 25006.

Changed files include the Booking refund SQL proposal and worker, isolated payment and enforcement tests, the Admin acceptance fixture, Web Booking and receipt models, Web unit and browser tests, the Mobile receipt model and this report.

## Completion matrix

### Newly executed evidence

The selected backend run passed 109 tests. The final 35-test backend rerun exercised the edited refund proposal and conflict path and overlaps the selected run. The opt-in restricted enforcement rerun passed. Web passed 318 and Mobile passed 146. All these final suites had zero failures and skips. Earlier Phase 12.1–12.3 counts remain historical evidence. Production Web build, targeted ESLint, changed Mobile syntax and Git whitespace checks passed.

Mocked Chrome checkout, receipt and history passed all seven widths, 320, 360, 390, 430, 768, 1024 and 1440 px, with zero overflow and no incorrect layout frames. Maximum measured checkout CLS was 0.005337. Receipt and history CLS were zero. Mocked Chrome integration passed at 390 and 1440 px with payment, cancellation, Wallet refund, participant share, receipt and resume coverage. Pending and processed card refunds displayed on real receipt routes using synthetic HTTP responses. An earlier receipt run timed out in the group scenario. The rerun passed the group and added card scenarios.

The authenticated Chrome and disposable PostgreSQL Wallet and Admin fixture passed once after updating pagination for the added Booking card record. It verified the read-only Booking card refund detail, original method, pending state, gateway reference and review flag. It also exercised authorized and unauthorized Wallet reads and database restart. Customer Wallet and Admin list/detail measured zero overflow at all seven widths. This brings the unique selected automated count to 575 including the connected fixture and restricted enforcement. Standalone mocked browser suites and overlapping reruns are reported separately.

The complete authenticated customer Web financial walkthrough on the isolated application stack and the account-switch, expiry and interruption matrix across both clients remain incomplete. Backend payment runs verify real PostgreSQL effects. Mocked Chrome and Mobile test projections do not by themselves qualify that combined acceptance.

| Requirement | Assessment | Basis or remaining gap |
|---|---|---|
| BP1 Refund Booking Payment | Partial | Wallet and mocked card acceptance. External merchant refund proof and operational handling remain unqualified |
| BP2 Pay for Booking | Partial | Isolated Wallet and mocked card acceptance. Actual card checkout and Android qualification outstanding |
| BP3 Calculate Participant Payment Share | Complete | Exact cents and consent scenarios |
| BP4 Deduct Booking Payment | Complete | Linked ledger debit and atomicity in fixtures |
| BP5 Pay Individual Booking Share | Partial | Accepted Wallet share contract. Broader authenticated multi-client participant flow remains unqualified |
| BP6 View Booking Payment Details | Partial | Isolated projections and receipts. Full authenticated cross-account client walkthrough remains open |
| BP7 Validate Wallet Balance | Complete | Restricted funding rules and isolated Wallet lifecycle regression |
| BP8 Complete Booking Payment | Partial | Confirmation and recovery in isolation. Gateway and unattended escalation unqualified |
| BP9 Track Participant Payment Status | Complete | Backend states, group acceptance and Mobile regressions |
| BP10 View Booking Payment History | Partial | Mocked history verified. No separate card refund event stream or full connected account switch/expiry matrix |

**70%** using four complete and six partial requirements. Same as the prior baseline. No actual Sandbox or physical Android qualification. No shared Neon or production GO. Phase 12.5 may proceed as local work after explicit approval, with connected coverage gaps and scheduling still open.
