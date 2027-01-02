# Phase 10.6.2 — Admin Wallet final acceptance

Rojitha at 86413cb, five unpublished commits. Qualification uses only temporary loopback PostgreSQL, generated credentials and synthetic data. Ordinary startup and the Wallet implementation were unchanged. No remote changes, production operations or shared migrations.

## Method

The opt-in adminRbac.postgres.test.js case reuses the operational Staff fixture, account identities, explicit RBAC cutover and session tables. The test seeds a synthetic customer profile and opening ledger credit before enforcement. Wallet projections use the guarded 02, 05 and 06 proposals in a fresh test cluster. The Admin identity and session services query PostgreSQL using the existing Staff test pool. The Wallet reader and operator use restricted SET ROLE connections discarded after each request. The test pool is owned by the fixture. This does not certify live runtime logins or inherited permissions.

Chrome runs the real Admin session provider, login form, route tree, layout and Wallet page over verified localhost HTTPS using browser-v1. MemoryRouter hosts the routes. Customer Web uses its real Wallet component and API client, with a synthetic session obtained through the customer login handler. The harness uses the actual backend routers in a dedicated Express composition. It does not boot unrelated production services. Customer verification uses a fresh read after remount, not live push synchronization.

The initial customer check exposed a missing same-origin API setting in the new test bundle. The first post-transition check selected an outgoing Admin summary. The corrected test waits for the customer-specific details element. An attempted account switch returned 409 while the original browser session remained active. The test now uses the supported session status and logout protocol between identities. These are test corrections. No login guard was removed.

## Security evidence and scope

- The Admin catalogue reserves Wallet read and update for SUPER_ADMIN. The RBAC suite checks exact grants, rejects removal of protected grants, protects the last eligible Super Admin and checks technical access. No restricted permission was assigned to manufacture a read-only role.
- Existing adminWallet.postgres and walletAdminLifecycle negative fixtures remove individual grants from a synthetic principal to exercise the two middleware gates independently. Those tests are supplemental. Actual persisted Super Admin grants remain intact.
- The existing account lifecycle suite checks suspension, rejected login, stale access and refresh rejection, reactivation without restoring revoked credentials, and independent approval protections. Existing legacy role-change qualification checks stale version rejection under the guarded fixture. No retired role endpoint was re-enabled. Browser session tests cover expiry boundaries using database time samples, rotation, replay and revocation. This was not a 15-minute physical idle wait.
- Wallet tests exercise same-state and correlation replay, conflicting concurrent versions, audit insertion failure rollback and denial of direct balance updates. Other suites cover financial interleavings, independent card handoff, Booking and Café credits, late receipts and access compatibility. No actual external payment or lock action.

## Retained device evidence

Phase 10.6.1 physical Android verification remains valid for the unchanged client. It showed ACTIVE → INACTIVE → ACTIVE at LKR 98.25 with details, history and Add Money availability matching the state. No new phone checks or physical checkout or refund execution. The original nine requirements do not require a new physical checkout for Admin W5. Keep device payment and session-expiry exercises separate from this acceptance scope.


## Connected results

Both rounds passed. The Super Admin signed in, navigated to Wallet Management, searched the directory, opened details and history, supplied the required reason and submitted. The form blocked submission without a reason. A double click yielded one successful status PATCH per round. Customer Web read the changed status after each action.

1. ACTIVE → INACTIVE produced exactly one audit row.
2. PostgreSQL restarted using the same temporary data directory. A fresh pool, HTTPS application listener and Chrome profile were created. The same test runner remained alive. Reauthentication recovered the same identities, inactive Wallet and audit history. INACTIVE → ACTIVE brought the total to exactly two rows.

Each event matched the Wallet ID, acting administrator ID, old and new states, REVIEW reason and transition time window. The balance remained LKR 98.25. All other Wallet fields, transaction rows and the linked synthetic payment matched the opening snapshot. The replacement pool retains the initial time zone so equal timestamps serialize consistently. The fixture is discarded after testing.

In both rounds anonymous and customer updates returned 401. Operational login to Admin returned 401. System Admin login succeeded but list and update each returned 403. Super Admin logout returned 204 and a subsequent update with the revoked session returned 401. Denied requests added no transitions.

## Regression evidence

| Newly executed group | Passed |
| --- | ---: |
| Backend PostgreSQL including RBAC | 51 |
| Backend feature tests | 167 |
| Staff login and session, Admin browser session | 29 |
| Customer Mobile | 141 |
| Web including Admin | 315 |
| Wallet PostgreSQL and Chrome | 26 |
| Connected persistent Admin case | 1 |
| Total | 730 |

Zero failures or skips in the final runs. The 729 baseline results were rerun. Earlier evidence and diagnostic reruns are excluded from the sum. Web production build and targeted ESLint passed. Eleven Mobile files parsed. Connected Wallet checks reported no horizontal overflow at seven widths from 320 to 1440.

Use the previous report's isolated PostgreSQL 18 test setup. In a dedicated backend test shell the extra cases are:

```powershell
node --test --test-concurrency=2 tests/staffLogin.test.js tests/staffSession.test.js tests/adminBrowserSession.postgres.test.js
$env:FITPOD_ADMIN_WALLET_ACCEPTANCE='1'
node --test --test-name-pattern='persistent Wallet acceptance' tests/adminRbac.postgres.test.js
```

## Isolated decision

| Requirement | Evidence | Result |
| --- | --- | --- |
| W1 View balance | Preserved balance across both changes | Complete |
| W2 View details | Customer status reads and retained Android details | Complete |
| W3 Transaction history | Connected history and unchanged ledger | Complete |
| W4 Transaction details | Retained device and transaction component coverage | Complete |
| W5 Manage Wallet | Authenticated portal, protected permissions, session rejection, persistent audit | Complete |
| W6 Activate | Reactivation following restart | Complete |
| W7 Deactivate | Connected disable and financial restrictions | Complete |
| W8 View customer wallets | Directory, details and transaction drill-down | Complete |
| W9 Search customer wallets | Connected search plus bounded PostgreSQL filters | Complete |

Equal weights with complete = 1, partial = 0.5 and missing = 0. W5 moves from partial to complete. Implementation remains 100%. Customer 4/4 (100%), Admin 5/5 (90% → 100%), overall 9/9 (94.4% → 100%).

- **GO for isolated functional acceptance.** The restart case covers service reconstruction and database persistence. It does not qualify a production process supervisor or session survival across process death.
- **NO-GO for shared Neon activation.** Obtain owner approval and independently verify target schema, runtime grants, protected credentials, audit retention and rollback readiness using the deployment checklist.
- **NO-GO for production.** Require approved shared validation, operational recovery rehearsal, monitoring and explicit release authorization. Preserve financial and audit evidence on rollback.
