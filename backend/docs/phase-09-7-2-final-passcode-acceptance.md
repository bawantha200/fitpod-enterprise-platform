# Phase 09.7.2 — Final passcode acceptance

## Decision

**Accepted for the isolated customer demonstration. GO to plan Phase 09.8.** Physical Tuya integration, device commands and deployment remain unverified and unapproved. No Phase 09.8 work started.

The primary worktree stayed on Rojitha at 86413cb, five commits ahead. Prior unpublished and uncommitted work remains in place. No staging, commit, push, Neon access, external payment or physical device lock operation was required.

## Root cause and correction

Booking Details used getAccessPassStatus, which needed a nonempty booking.access_passcode to mark an otherwise eligible booking Active. The repository deliberately returns null for this field on ordinary booking reads. Only an authorized access read can decrypt it. Meanwhile AccessPassScreen consulted the viewer-specific status endpoint, which checks payment, authorization, time and, for durable mock bookings, confirmed installation. This explained the contradictory labels.

Both screens now use useDemoPass and GET /api/bookings/:id/access/status. Booking Details omits the history request and never treats booking metadata as disclosure authority. It loads the credential only on explicit reveal through GET /api/bookings/:id/access. Active needs the matching booking, supported provider, explicit credential availability and a valid server window. Status replies carrying a code fail closed. The shared hook handles bounded polling, aborts, stale generations, expiry and retry. The details card unmounts on blur, background or reload. Account and booking changes replace the details subtree. Different keys separate group and cancellation panels. Both cards display the returned state instead of flattening Revoked and Preparing into Inactive.

The isolated USB transport now uses the existing session revision guard for rejected requests. A late 401 cannot invalidate a newer account. The demo-only copy action reads back the actual Android clipboard, compares the exact string, clears it and confirms the active clipboard is empty. Normal clients keep their ordinary copy behavior.

## Physical Android and Web evidence

The installed com.fitpod.customer.dev.usb971 ran through localhost Metro 8197 and trusted HTTPS 127.0.0.1:5297. Both original apps remained installed. Lost USB reverse mappings were restored with --no-rebind. The private authentication helper entered only the synthetic owner credential into the masked app field. Temporary helper files were removed from the phone and computer.

| Check | Evidence |
|---|---|
| Preparing | Worker paused before new fixture issuance. Android Booking Details, dedicated access screen and isolated Chrome all showed Preparing. |
| Active | Restricted worker resumed. Both phone screens and Chrome displayed Active after confirmation. |
| Leading zero | The phone exposed six individual numeric cells with a zero first digit. No value was printed or persisted in this report. |
| Clipboard | Android displayed Copy verified and cleared after exact read-back and empty-string verification. This checks the current clipboard only. OEM clipboard history is outside the app's control. |
| Mock keypad | The same newly issued credential was retrieved via the authenticated isolated API. Incorrect input was denied, correct input granted and simulated relock confirmed. Keypad operation was tested through the fixture harness, not physical hardware. |
| Revoked | The restricted cancellation function requested access revocation for only the marked synthetic booking. The booking stayed CONFIRMED with payment COMPLETED. Both Android screens and Chrome displayed Revoked. Read-only evidence confirmed the provider state, event and matching mock removal. |
| Expired | Both phone screens showed Expired on an older booking. |
| Session expiry | The isolated backend issued a new 90-second synthetic session using its normal JWT expiry setting. The phone loaded authorized details, then returned to Login after expiry while polling. No clock adjustment, manual token edit or authentication bypass. The default demo backend was restored and fresh owner login reached Home. The expiry response body was not captured. |
| Other coverage | Phase 09.7.1 independently verified network failure and refresh, unpaid and unrelated denial, account switches and cancellation. This run also covered stale responses, failure recovery and reauthorization in automated tests. |

## Regression results

| Suite | Passed |
|---|---:|
| Backend selected regression tests | 157 |
| Disposable PostgreSQL and integration tests including stale PID recovery | 38 |
| Customer Web | 310 |
| Customer Mobile | 136 |
| Total | 641 |

No failures or skips in those runs. Web production build and offline Android export passed. The actual existing Android app ran the updated JavaScript. No replacement APK was installed. Normal Web 5173 and both isolated HTTPS health endpoints on 5297 and 5397 returned 200. Normal Metro 8098 remained bound separately. Database startup on 16597 was idempotent and the worker restarted with restricted permissions. The worker cannot update payments and Booking cannot directly read the queue. Normal live database flows were not exercised.

Persistent fixture counts moved from 11 bookings, 18 successful payments and 11 confirmations to 12, 20 and 12 respectively. One additional synthetic group with two paid shares was created. All 10 earlier refunds still matched full linked credits for six cancellations. Zero duplicate successful booking/customer pairs and zero duplicate refund links. The access-only revocation did not cancel the booking or create a refund. No historical confirmation was rewritten.

## Files changed in this phase

- customer-mobile/src/views/screens/BookingDetailsScreen.js
- customer-mobile/src/views/screens/AccessPassScreen.js
- customer-mobile/src/features/booking/useDemoPass.js
- customer-mobile/src/services/api/apiClient.js
- customer-mobile/tests/bookingAccessPass.test.js
- customer-mobile/tests/helpers/groupBookingApiRender.js
- customer-mobile/tests/smartAccess.test.js
- backend/src/modules/booking/access/isolatedIntegration.js
- backend/src/modules/booking/repositories/groupWalletWorkflowRepository.js
- backend/scripts/access-demo/demo.ps1
- backend/scripts/access-demo/runtime.cjs
- backend/scripts/access-demo/group.cjs
- backend/scripts/access-demo/verify.cjs
- backend/scripts/access-demo/browser.cjs
- backend/scripts/access-demo/evidence.cjs
- backend/docs/phase-09-7-2-final-passcode-acceptance.md

## Rehearsal controls and limits

Follow phase-09-7-1-startup-android.md for ordinary startup. Check and Evidence are sufficient to inspect the saved fixture. Do not rerun creation for routine startup.

- Group -Mock -Acceptance LeadingZero creates a new synthetic group and charges two fixture shares. Only the verified isolated test transaction on 16597 uses the randomized zero-prefixed boundary case. Ordinary issuance retains its previous range. No lock model length or production support for leading zeros is implied.
- Browser -Mock -Acceptance Preparing, Active or Revoked checks the latest group in isolated Chrome without creating another checkout. The default Browser command does create a synthetic checkout.
- Exercise -Mock needs the isolated worker stopped because they share a single writer. Restart Worker -Mock afterwards.
- Group -Mock -Acceptance Revoke applies only to the marked, active acceptance group. It changes access intent without changing the original financial evidence. The latest group is intentionally revoked, so Inspect and Exercise expect a different, active fixture for future rehearsals.
- Backend -Mock -Acceptance ShortSession is a temporary isolated expiry test profile. Keep Backend -Mock as the normal rehearsal launcher.

The prior startup guide's pending acceptance decision is superseded for this demo. No production TLS configuration, credentials or provider integrations were changed.
