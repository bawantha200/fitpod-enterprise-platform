# Track B.3 Android native social sign-in

FitPod uses Expo, React Native, npm and expo-dev-client. Expo autolinks the local fitpod-social-auth module. Its Android Google integration uses Jetpack Credential Manager and the Play Services bridge 1.6.0 with Google ID 1.2.0. Google ID 1.2.1 requires Kotlin metadata that the current compiler rejects. Expo Go cannot load the native module.

Google uses the explicit Credential Manager sign-in request with `setNonce(nonce)` and returns the ID token. The nonce proof stays in FitPod’s exchange. This uses the Android platform SDK without a paid Universal Sign-In license. [Google explicit sign-in API](https://developers.google.com/identity/android-credential-manager/android/reference/com/google/android/libraries/identity/googleid/GetSignInWithGoogleOption.Builder)

## Local Android mock build

The existing Android project uses package `com.fitpod.customer` and activity `com.fitpod.customer.MainActivity`. Prerequisites are the existing generated `customer-mobile/android` project, Node and npm, an Android SDK with the `android-37.0` platform, Build Tools `37.0.0`, NDK `27.1.12297006`, Gradle `9.4.1` from the wrapper, and a detected JDK 17 toolchain for the React Native Gradle plugin. A newer compatible JVM such as Android Studio’s JBR can launch Gradle while the plugin uses JDK 17. Use an x86_64 emulator or change the architecture argument to `arm64-v8a` for an ARM device. A local install uses the existing application ID, so use a dedicated test emulator without an existing FitPod installation.

From `customer-mobile`, with the existing dependencies installed and `JAVA_HOME` pointing to a compatible launch JDK:

```powershell
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_NO_CLIENT_ENV_VARS = '1'
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_OFFLINE = '1'
$trackBJdk17 = '<absolute directory of installed JDK 17>'
$trackBCmakeRoot = Join-Path $env:TEMP 'fpb3-cxx'
Push-Location android
.\gradlew.bat --no-daemon --console=plain -I ../scripts/trackB3WindowsCmake.init.gradle "-Dfitpod.trackb3.cmakeRoot=$trackBCmakeRoot" '-Dfitpod.trackb3.cmakeVersion=3.31.6' "-Porg.gradle.java.installations.paths=$trackBJdk17" '-Pkotlin.compiler.execution.strategy=in-process' '-PreactNativeArchitectures=x86_64' '-PfitpodTrackBAllowProviderAuth=false' :app:assembleDebug
Pop-Location
```

Gradle needs Google Maven and Maven Central access on first use or a populated dependency cache. Pass `--offline` when those artifacts are cached. The Expo offline setting applies to Expo, while Gradle controls its own dependency resolution. The init script uses a short staging directory and limits generated object paths. Install Android SDK CMake `3.31.6` for its Ninja `1.12.1` and verify Windows long paths are enabled. The invocation selects this toolchain for the local build. The build requires no provider app IDs. The native module refuses provider calls in this mock build. [Expo Windows path guidance](https://docs.expo.dev/troubleshooting/windows-long-paths/)

The Track B.3 x86_64 build completed with Gradle 9.4.1 and CMake 3.31.6. APK signature verification passed. The merged manifest had Facebook auto-initialization and the callback activity disabled and contained no Facebook initialization provider. `TRACK_B_PROVIDER_AUTH` compiled as `false`. No emulator or device installation was performed. The isolated backend suite passed 21 tests and the mobile suite passed 14.

After a successful build, use the following from `customer-mobile` with a dedicated emulator running:

```powershell
adb devices -l
adb -s <emulator> shell pm list packages -u com.fitpod.customer
adb -s <emulator> install -R .\android\app\build\outputs\apk\debug\app-debug.apk
adb -s <emulator> reverse tcp:8094 tcp:8094
npm run start:track-b3
```

Stop if the package inventory contains `com.fitpod.customer`. Open the development client with the loopback URL on port `8094`. Expect the **Track B.3 preview** banner before using sign-in. The launcher disables dotenv and telemetry, clears inherited public configuration, binds Metro to localhost, and selects the mock entry only in a development bundle. The preview uses in-process fake SDK and API responses and stores its synthetic session in a dedicated SecureStore key. It makes no provider or backend calls. The regular isolated suites still exercise the existing Express composition through loopback with mocked JWKS and persistence. The mock password account is `preview@example.invalid` with password `preview-only`. [Track B.4.1 qualification steps](track-b41-provider-qualification.md)

## Nonproduction credentials for a future approved provider test

**Android development signing.** Derive public fingerprints from the key that actually signs the test APK. For the existing local debug configuration, run `keytool -list -v -keystore .\android\app\debug.keystore -alias androiddebugkey` from `customer-mobile`. The current debug certificate reports SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` and SHA-256 `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`. Recompute the public fingerprints if the signing key changes.

**Google.** In a separately approved nonproduction project, configure an Android OAuth client for `com.fitpod.customer` and the debug SHA-1. Configure a Web application OAuth client for the server audience. Pass that Web client ID as the mobile `googleClientId` and use it in the isolated backend `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_IDS` allowlist. If a real token contains `azp`, verify that it meets the existing audience and authorized-party policy during qualification. Credential Manager handles its native interaction and FitPod configures no custom Android callback URL for this flow. The repository has no iOS bundle identifier or iOS project. An iOS integration needs an approved bundle identifier, macOS/Xcode, an iOS OAuth client and its reversed-client-ID URL scheme, the Web server client ID, and qualification of GoogleSignIn’s custom-nonce API available since 9.0.0. [Android Sign-In implementation](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation) · [iOS configuration](https://developers.google.com/identity/sign-in/ios/start-integrating) · [iOS nonce support](https://developers.google.com/identity/sign-in/ios/release)

The Android login composition accepts the Expo bridge returned by `requireOptionalNativeModule('FitPodSocialAuth')` and an explicit `post` transport for the isolated FitPod API. The provider input is the Google Web client ID. When approving a live-device test, connect that composition to the existing login screen and `AuthSessionProvider` in an isolated development entry with its own API and storage configuration. Keep the mock preview’s in-process transport separate from any build using real provider credentials.

Google documents that hybrid apps can receive a distinct `azp`. FitPod currently requires any `azp` to be an allowlisted member of the token’s audience. A single-audience token with a separate Android presenter will fail closed. Inspect the actual signed claims during the approved device test. If that token shape occurs, review an explicit presenter-to-audience policy before accepting it. [Google ID-token claims](https://developers.google.com/identity/openid-connect/openid-connect#an-id-tokens-payload)

## Shared replay proposal

After separate persistence approval, add an adapter backed by the existing approved transactional datastore. Persist only digests for the Google nonce and proof, with the provider namespace and challenge expiry. Once provider verification succeeds, use one transaction to atomically consume an unexpired challenge whose nonce digest matches and insert a uniquely indexed credential digest scoped to provider and issuer. Retain those replay records through the accepted credential expiry and clean up expired entries separately. Duplicate inserts, expiry, store unavailability and unconfirmed commits fail closed. Test simultaneous redemptions through two independent instances, restart behavior, stale challenges and credentials, rollback, and TTL cleanup before activation.

Phase 2.3.1 stays open with its production audit paused. The provider, identity, revocation, concurrency and TLS prerequisites in the existing migration proposal still apply.
