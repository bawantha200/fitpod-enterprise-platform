# Native release verification

These checks require a separately authorized release exercise. Desktop fixtures cannot certify either platform.

1. Confirm the release API is an explicit HTTPS origin and startup cannot silently select a development host. Check EAS profiles, native application identifiers, signing ownership, version increments, store metadata and privacy declarations. Confirm the iOS bundle identifier outside app.json.
2. Validate clean Android and iOS builds with the pinned Expo and NativeWind toolchain. Inspect the merged Android manifest and final iOS entitlements and usage strings. Verify the audio recording and advertising permission choices on actual binaries.
3. Check authentication, registration, session persistence, rejection, offline restore, logout and account switching on devices. Verify native SecureStore cleanup and ensure logs and background snapshots do not expose sensitive data. Verify platform availability of social login. The local social module declares Android.
4. On physical devices exercise tab and legacy root routes, booking selection, back navigation, app suspension, expired holds, cancellation, group transitions and access-pass revocation. Validate safe areas, text enlargement, keyboard, accessibility labels, reduced motion and tablet layouts.
5. In a separately approved payment sandbox, exercise SDK availability, dismissal, failed or delayed callbacks, network loss, duplicate taps, pending verification and restoration. Verify server receipts and balances before confirming any successful payment. Do not use real funds.
6. Verify launch performance, long-list scrolling and background timer cleanup in release-like builds. Record platform, OS, build, environment, outcome and owner for each check.
7. Resolve release scope for simulated café ordering, notifications, support and profile editing. Obtain explicit product and QA sign-off before distribution.
