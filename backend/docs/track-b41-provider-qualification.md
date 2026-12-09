# Track B.4.1 Android qualification and provider preparation

This checkpoint uses the existing signed debug APK on an isolated Android emulator. The preview uses in-process provider and API fixtures and an isolated SecureStore key for the synthetic session. The default native provider switch remains `false` and the normal Express application still returns `503 DIRECT_SOCIAL_AUTH_DISABLED`.

## Run the isolated preview

Use the compatible `Medium_Phone_API_37.0` local AVD or an explicitly approved equivalent with `x86_64` support. Select it explicitly in ADB. Confirm the AVD name with `adb -s <emulator> emu avd name` and check `adb -s <emulator> shell pm list packages -u com.fitpod.customer`. Stop if the inventory includes that package. For a free package, use `adb -s <emulator> install -R <path-to-debug-apk>` so Android also refuses replacement. Keep the radios off and start the emulator with a blocked outbound proxy and an unreachable DNS resolver for the local mock qualification. Use a read-only AVD with snapshots disabled for this temporary test boot. [Android Emulator flags](https://developer.android.com/studio/run/emulator-commandline) · [Emulator proxy scope](https://developer.android.com/studio/run/emulator-networking-proxy)

In `customer-mobile`, run `npm run start:track-b3`. Verify that Metro reports `http://localhost:8094` and that the host listener is on loopback. Run `adb -s <emulator> reverse tcp:8094 tcp:8094` and launch the dev-client URL:

```powershell
adb -s <emulator> shell am start -W -a android.intent.action.VIEW -d 'exp+customer-mobile://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8094' -n com.fitpod.customer/.MainActivity
```

The preview banner identifies mock mode, module availability, and the native provider gate. Tap **Mock scenario** to cycle through deterministic responses. Use **Success** to exercise both provider buttons. Use **Loading** to observe the progress indicator, **Cancelled** to exercise the mock SDK cancellation, and the named error scenarios to check the resulting dialogs. Use Facebook for **Onboarding blocked** and **Unsupported token**. The fixture password account is documented in the Track B.3 runbook. To verify restoration, sign in, force-stop only `com.fitpod.customer`, and relaunch the same dev-client URL. To verify logout, tap **Return to login**, force-stop, and relaunch again. The preview stores only its synthetic token under `fitpod.track_b41.mock_session`. [Debug APK and mock account](track-b3-native-auth.md)

## Observed B.4.1 results

ADB 37.0.1 connected to the authorized Android API 37 x86_64 AVD in a temporary read-only boot. Google Play Services was present. The existing B.3 APK matched its recorded SHA-256, verified under APK Signature Scheme v2, and installed with `-R` after the inventory showed the package was free. Metro served the updated JavaScript to that APK, so this checkpoint used the existing native build. The Android preview banner reported the module linked and native provider auth disabled.

| Check | Emulator observation |
| --- | --- |
| Login render and Google fixture | The login form rendered. Google’s mock challenge and separate proof passed the fixture exchange and opened the signed-in preview. |
| Facebook classic-token fixture | The mock classic access token passed the adapter and opened the signed-in preview. |
| Password fixture | The normal login form accepted the synthetic account and opened the signed-in preview. |
| SecureStore and restart | The synthetic session restored after an app force-stop and relaunch. Logout returned to the login screen and remained effective after another restart. |
| Loading and cancellation | The Google connecting label appeared during the delayed fixture. Cancellation showed the Google sign-in cancelled dialog. |
| Invalid credential and linking | The fixture displayed the expired-or-invalid and existing-account messages. |
| Onboarding, token type and disabled | The fixture displayed the Facebook registration restriction, unsupported-token and disabled-sign-in messages. |
| Network failure | The injected transport failure showed the connection error dialog. |

The guest had airplane mode enabled, Wi-Fi and mobile data off, and no default IPv4 or IPv6 route. Metro listened on IPv4 loopback. The scoped runtime log scan found no fixture credential values or fatal app crashes. The APK contained no embedded JavaScript bundle or environment file entry. The app and native module release dependency reports contained no Google ID, Credential Manager or Facebook Login artifacts. The offline app graph could not resolve an unrelated `androidx.browser:browser:1.6.0` reference, so this was a dependency inspection and no release APK was assembled.

The backend regression suite passed 21 of 21. The mobile suite passed 15 of 15 after the preview and launcher changes. Emulator coverage used synthetic session storage and mock provider responses. Google signature and claim checks were exercised with synthetic signed tokens in the backend suite. Live provider authentication, real-provider token freshness and claims, and actual production account linking require separate qualification.

## Provider configuration for a later authorized checkpoint

The Android package is `com.fitpod.customer`, with activity `com.fitpod.customer.MainActivity`. Confirm the signing certificate directly from the exact approved APK with `apksigner verify --print-certs`. Use the debug certificate SHA-1 and SHA-256 and Meta development key hash recorded in the runbook only when that certificate matches the qualification APK. They are public certificate identifiers. [Development signing fingerprints](track-b3-native-auth.md)

- **Google.** In the approved nonproduction Google Auth Platform project, configure an Android OAuth client for the package and signing SHA-1. Configure a Web OAuth client for the backend audience. Use that public Web client ID as the Android bridge’s `googleClientId` and the isolated backend’s `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_IDS`. Keep the OAuth app in the approved testing configuration and add the designated test accounts when required by its audience and consent policy. The Credential Manager Android flow owns its platform interaction. Check `azp` in a signed token and apply the existing rule that it must be an allowlisted member of `aud` when present. If Google emits an Android presenter distinct from the Web audience, record the rejection and review an explicit presenter-to-audience policy separately. Google client secrets stay outside the app and are unnecessary for its direct ID-token exchange. [Credential Manager setup](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation) · [Google ID-token claims](https://developers.google.com/identity/openid-connect/openid-connect#an-id-tokens-payload)
- **Facebook.** In the approved nonproduction Meta app, configure classic Android Facebook Login with the package, main activity and Base64-encoded debug SHA-1 key hash. Use development mode and designated users with accepted app roles or permitted test-user accounts. Set the public App ID consistently in `fitpodTrackBFacebookAppId`, `facebookAppId`, and the isolated backend `FACEBOOK_APP_ID`. The native adapter also receives the app’s public `facebookClientToken`. Keep `FACEBOOK_APP_SECRET` server-side in the isolated secret store. Pin `FACEBOOK_GRAPH_API_VERSION` explicitly to a version supported by the approved app and both Graph operations. Meta lists `v26.0` as supported at preparation time. Confirm the approved app’s version at execution. Validate the SDK’s `fb<APP_ID>` or package-specific fallback redirect. Keep new-customer provisioning blocked. [Meta Android login setup](https://developers.facebook.com/docs/facebook-login/android/v2.4/) · [Meta development-mode roles](https://developers.facebook.com/docs/facebook-login/changelog/) · [Graph API versions](https://developers.facebook.com/docs/graph-api/changelog/versions/)

## Track B.4.2 Google qualification plan

Gate execution on separate approval of the nonproduction app, designated test accounts, device, and provider network routes. Use a dedicated debug composition, the existing Google verifier and FitPod JWT issuer, fake persistence, and a synthetic FitPod customer with an explicit fixture mapping to the approved tester. Fail startup if production configuration or a real pool can be loaded. Limit transport to the approved dev origin and the required provider endpoints, with no production API route. Keep the normal application mounted without a direct provider composition.

Exercise a fresh bound challenge and verify the signed nonce, issuer, signature, audience, authorized presenter, subject, time claims, and email evidence against the selected configuration. Exercise expiry, wrong proof, cancellation, and a controlled replay. Verify only the isolated FitPod JWT is persisted in the isolated namespace. Record verification assertions and safe error codes. Keep tokens, nonce proofs, and provider account identifiers out of retained records.

## Track B.4.3 Facebook qualification plan

Get separate approval for Meta configuration and live authentication. Use the same dedicated process boundary with a nonproduction Meta app, designated tester, the existing Graph verifier, and a synthetic existing-customer fixture. Verify classic token type, application identity, app-scoped user identity, token freshness, token and data-access expiry, and `/me` consistency. Check denied email permission for an eligible existing mapping, cancellation, unsupported token type, replay, and refusal to create a new customer. Keep raw credentials in volatile memory and exclude Graph request URLs and response payloads from logs. Any future provider success establishes only the tested verification contract and isolated FitPod session.

Phase 2.3.1 remains open and the audit remains paused. Shared replay, production mapping provenance, uniqueness, actual PostgreSQL concurrency, revocation, TLS, iOS integration and Facebook onboarding retain their existing prerequisites. [Phase and database prerequisites](track-b-authentication.md)
