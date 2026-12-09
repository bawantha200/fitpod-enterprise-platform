# Track B.4.2 nonproduction Google qualification

## Google Cloud setup by the test account owner

1. Open the approved **nonproduction** project. Under **Google Auth Platform → Branding**, set the test app name and support contact. Under **Audience**, use the audience approved for the test account. For an External app in Testing mode, add the designated account under **Test users** if required by the consent configuration. Use an account whose Gmail or Google Workspace address can supply Google-authoritative email evidence. [Google Auth Platform](https://support.google.com/cloud/answer/15544987)
2. Open **Clients → Create client → Android**. Enter package `com.fitpod.customer` and SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`. This is the public SHA-1 for the repository’s development signing certificate. Verify it against the qualification APK with `apksigner verify --print-certs <apk>`. [Google OAuth clients](https://support.google.com/cloud/answer/15549257)
3. In the same project, open **Clients → Create client → Web application**. Give it a qualification-specific name. This native Credential Manager flow has no web callback or browser JavaScript origin to register. Use its public client ID as the server client ID and the sole accepted token audience. The Web client secret is unnecessary for ID-token verification. [Android Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation)
4. Copy only the public Android and Web client IDs. Set the test account address locally in the backend shell. A Google token can identify the Android client as `azp` while targeting the Web client in `aud`. The qualification verifier accepts that exact registered pair on a single Web audience and retains the strict policy in the normal composition. [Google token claims](https://developers.google.com/identity/openid-connect/reference)

## Separate local Android build

Use the existing `customer-mobile/android` tree, JDK 17 toolchain, Android SDK 37, NDK `27.1.12297006`, and Windows CMake `3.31.6` from the B.3 runbook. Run the command from `customer-mobile/android`. Replace the JDK path with your existing JDK 17 installation.

```powershell
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_NO_CLIENT_ENV_VARS = '1'
$env:EXPO_OFFLINE = '1'
$env:EXPO_NO_TELEMETRY = '1'
$fitJdk17 = '<installed JDK 17 directory>'
$fitCmake = Join-Path $env:TEMP 'fpb3-cxx'
.\gradlew.bat --no-daemon --console=plain -I ../scripts/trackB3WindowsCmake.init.gradle "-Dfitpod.trackb3.cmakeRoot=$fitCmake" '-Dfitpod.trackb3.cmakeVersion=3.31.6' '-Dfitpod.trackb42.separateBuild=true' "-Porg.gradle.java.installations.paths=$fitJdk17" '-Pkotlin.compiler.execution.strategy=in-process' '-PreactNativeArchitectures=x86_64' '-PfitpodTrackBAllowProviderAuth=false' '-PfitpodTrackBGoogleQualification=true' :app:assembleDebug
```

The qualification build writes to `android/app/build/track-b42/outputs/apk/debug/`. The ordinary debug APK keeps its existing path and gate. The qualification APK retains the same package and signing certificate so it uses the exact Android OAuth client registered above. Use a disposable compatible emulator only when its package is free. Check with `adb -s <emulator> shell pm list packages -u com.fitpod.customer`, stop on an existing package, and use `adb -s <emulator> install -R <qualification-apk>` to disallow replacement. The qualification native build keeps `TRACK_B_PROVIDER_AUTH=false`, sets `TRACK_B_GOOGLE_QUALIFICATION=true`, and leaves the Facebook redirect disabled. [Existing build and emulator prerequisites](track-b3-native-auth.md)

## Local service and device interaction

Run the backend from the workspace root in a fresh shell. The test address stays in that process, and the JWT key is generated in memory for each start. Start the service only with the approved nonproduction inputs.

```powershell
$env:FITPOD_B42_CONFIRMED_NONPRODUCTION = '1'
$env:FITPOD_B42_ANDROID_CLIENT_ID = Read-Host 'Public Android OAuth client ID'
$env:FITPOD_B42_WEB_CLIENT_ID = Read-Host 'Public Web OAuth client ID'
$env:FITPOD_B42_TEST_EMAIL = Read-Host 'Local approved test account email'
npm --prefix backend run start:track-b42
```

In a separate terminal run `npm --prefix customer-mobile run start:track-b42`. Confirm the backend listens on `127.0.0.1:8765` and Metro listens on loopback port `8095`. Pick the approved local emulator explicitly. Use a disposable device profile with only the qualified app and designated account. Google Play Services needs Google connectivity for live sign-in. Do not use a profile with other FitPod installs or production credentials. Keep unrelated apps and provider activity outside this device session.

```powershell
adb -s <emulator> reverse tcp:8765 tcp:8765
adb -s <emulator> reverse tcp:8095 tcp:8095
adb -s <emulator> shell am start -W -a android.intent.action.VIEW -d 'exp+customer-mobile://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8095' -n com.fitpod.customer/.MainActivity
```

Confirm the banner **Track B.4.2 Google qualification** and **Google-only build**. The account owner taps **Continue with Google** and completes the platform account prompt directly on the device. Credentials and MFA remain in the Google UI. The app talks only to the local qualification service over the fixed native transport. The backend uses only the Google public JWKS endpoint for verification and has no production API, database, or Meta route.

The app tests an unknown proof, a valid proof for another nonce, correct redemption, and replay of the redeemed credential. The backend binds the approved authoritative account to a single synthetic customer in process memory. It issues the existing FitPod customer JWT under a dedicated ephemeral key and qualification issuer and audience. The qualification app writes the isolated JWT to its own SecureStore key, reads it back, and sends the read-back value for validation by the loopback service. It clears the qualification key on success or failure. The normal FitPod session key and user account store are outside this flow. A Google account added in the system prompt belongs to the emulator profile. Adding it can outlast the five-minute FitPod challenge, in which case return to the app and start a new attempt with the saved test account. Evidence consists of issuer, audience and presenter classifications, claim validity, email-evidence class, challenge outcomes and the isolated session outcome. Nonce consumption and replay protection apply within this single process. Shared atomic consumption remains a prerequisite for any multi-instance deployment. Never copy tokens or proofs from a device or log. The device account owner can close the disposable emulator when finished without copying account state back into the primary AVD.

Run `npm --prefix backend run test:track-b`, `npm --prefix backend run test:track-b42`, and `npm --prefix customer-mobile run test:track-b2` for isolated regressions. No live Facebook testing or later phase is part of this checkpoint. Phase 2.3.1 remains open and the production audit remains paused. [Phase and audit prerequisites](track-b-authentication.md)
