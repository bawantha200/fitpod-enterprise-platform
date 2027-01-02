# Phase 12.5 — Connected Customer Booking acceptance

## Scope

Rojitha at 86413cb with five unpublished commits. Existing work was preserved. This phase uses the actual Customer Web production build served over trusted local HTTPS, actual Express customer authentication and Booking and Wallet routes, and an opt-in PostgreSQL 18 cluster created and verified by the restricted Booking enforcement harness. Vite uses a relative API URL for the fixture. The browser uses a temporary profile. PayHere submission routes and all other mutations outside the walkthrough are blocked. The fixture does not access a persistent demo or shared Neon.

## Confirmed defect

The ordinary Booking details query selected encrypted passcode columns and calculated a decryption condition even though its response returned no passcode. The connected payment route hit SQLSTATE 42501 under the restricted writer. Ciphertext, IV and authentication tag are now selected only for the dedicated access flow. The ordinary endpoint still exposes the established nonsecret access timestamps and status. The restricted fixture explicitly verifies a direct ciphertext read is denied. No real grants or access rules were changed.

The connected fixture runs different restricted sessions for shared login and Wallet reads and the Booking writer. Additional fixture-only access for public profile and ordinary nonsecret Booking detail fields is scoped to the temporary database. It uses the existing authorized contact lookup. Synthetic credentials stay within the fixture and its private browser control channel. The opt-in enforcement tests run the existing guards before adding the walkthrough.

## Connected results

The final connected run passed in Chrome at desktop width. It used the real login form, selected the seeded pod and a future available slot and duration, reviewed the server-calculated price and placed a versioned hold. The hold had no payment, debit or passcode. The checkout displayed the opening balance. The customer confirmed Wallet payment and the fixture deliberately returned HTTP 504 after the real database commit. The client fetched the Booking again, reached confirmation and made exactly one payment POST.

| Stage | Financial and access evidence |
|---|---|
| Hold | Opening balance intact, no debit |
| Confirmation | Balance fell by the quoted amount, one successful payment, one matching debit in the payer's Wallet and one active passcode |
| Receipt refresh | Same database snapshot. Booking payment history linked to the original receipt |
| Eligible cancellation | One cancellation request, one linked credit for the full amount to the original Wallet, opening balance restored and passcode revoked |
| History and receipt | Both the Wallet booking and refund appeared. The cancelled receipt showed the Wallet credit |
| Account switch | A second synthetic customer could not display the first customer's receipt |
| Expiry and recovery | A short-lived owner session expired, an API request returned 401 and the receipt was unavailable. Fresh owner login restored the credited receipt. No further financial change |

The earlier runs exposed a fixture identity mismatch, a duration-selection timing issue and a stale expectation that the payment page would wait for a confirmation link. The app navigates directly to confirmation. The final test checks that destination. Nonessential website content and chatbot routes were outside this fixture and returned 404. The standalone access worker and callback tests use synthetic data. The connected test covers Wallet checkout only. Its simulated lost response is a post-commit HTTP failure, with no actual provider operations.

## Reproduction

Build Web with VITE_API_URL=/api using npm.cmd run build from web-app. From backend set NODE_ENV=test, M02_LOCAL_PG=1, FITPOD_BOOKING_CONNECTED_TEST=1 and DATABASE_URL to an unreachable loopback placeholder. Run node --test tests/bookingEnforcement.postgres.test.js. The harness creates and checks its own PostgreSQL 18 cluster. Chrome and the existing trusted localhost development certificate are required.

## Changes and limits

New runs passed 47 backend regressions, the separate connected enforcement suite, 318 Web and 148 Mobile tests, with zero final failures or skips. The connected suite includes the existing enforcement checks. Web production build, targeted Web ESLint, Mobile syntax, changed backend syntax and Git whitespace checks passed. Phase 12.4 counts are historical.

The production change is in bookingRepository.js. The opt-in enforcement harness, connectedBookingCustomer.js and walletBrowser.js provide the connected test. Mobile mobileArchitecture.test.js adds lost-response recovery and rejection cases for expired and foreign sessions. The Mobile cases exercise the payment hook with simulated API outcomes.

This phase retains the 70% Booking Payment Management assessment. The connected Customer Web Wallet gap is closed for the tested path. Full connected group and card journeys, physical Mobile checkout, external merchant and refund qualification and unattended reconciliation remain open. Both Wallet Sandbox approvals remain unused. Shared Neon and production remain NO-GO.
