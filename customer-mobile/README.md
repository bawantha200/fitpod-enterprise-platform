# FitPod Customer Mobile

Expo SDK 58 · React Native 0.88 · React 19 · JavaScript

## Local development

Run commands from customer-mobile. Use the repository lockfile and an already provisioned dependency tree. Node 22.16.0 was used for the local checks. Keep the backend sibling checkout available because the isolated Track B harness uses its network and database guard.

- Compare local configuration with .env.example. EXPO_PUBLIC_API_URL points to the approved API. The config adds /api if needed. Public Expo variables ship to the client. Never put merchant secrets, private keys or passwords there.
- Use npm start with a development client for native flows. npm run web starts the web target. npm run android and npm run ios invoke native tooling. Check [native readiness](NATIVE_RELEASE.md) before relying on device behavior.
- npm test runs the isolated Track B cases and both JavaScript and CommonJS test files in tests/. npm run test:track-b2 runs only the isolated auth track. Keep simulated service and timer fixtures deterministic. Never use live payment or production resources in these tests.
- npm run lint parses mobile JS, checks literal import resolution and selected dependency rules, and reports unbound src names against the checker runtime. It uses the Babel toolchain already available through Expo. It does not check hook dependency arrays, native linking, Metro platform resolution or styling. If dependency changes are approved later, pin test tooling explicitly and evaluate eslint-config-expo with React Hooks checks.
- For offline checks run npm ls --all --offline and the local Expo CLI with config --type public --json and install --check in offline CI mode. Avoid publishing configuration output. Track B3 and B42 scripts are separate qualification entries.

## MVVM conventions and ownership

- App.js and navigation/AppNavigator own composition. Only the authenticated stack mounts BookingStateProvider. Its lifetime includes MainTabs and root aliases Booking and PodDetials. Preserve those route spellings until all callers migrate. Use navigation/bookingRoutes for tab destinations from either stack. Authentication changes unmount booking state and clear cached holds.
- Views render, collect input and own prompts. HomeScreen uses useHomeViewModel for loading and refresh. The booking feature reconciles the home snapshot. Booking selection, time options and flow remain in viewmodels. Group invitations own quotes, responses and membership, while friends owns relationships.
- PaymentScreen delegates to features/booking/useBookingPayment. usePaymentViewModel formats the selection and owns method choice. The hook owns countdown, cancellation, balance, verification and confirmation navigation. bookingPaymentApi owns the booking paths. A provider callback alone never establishes success.
- Wallet top-ups use paymentService and walletService. Their request helper and the shared lazy SDK adapter live in features/payments. Booking uses bookingPayhereService and its own booking and order status contract. Keep the legacy order-based path under its existing contract test until API ownership is resolved.
- Shared HTTP lives in services/api/apiClient. Use its request interceptor for session headers. Do not add a second token cache or log credentials, passcodes or response bodies. Preserve auth revision checks and authSessionService SecureStore behavior. Native social auth and session bootstrap have specialized transports.
- Keep feature data adapters free of view imports. Screen → presentation hook → service or feature data adapter → shared transport. Business helpers must not depend on React views. Existing services may import feature data adapters, never presentation hooks. Share UI in views/components when truly reused. Keep navigation independent of business decisions.
- Café owns its cart, models and ordering flows. Menu data is live. Checkout, order tracking and payment are simulated. Notification actions, customer support and profile editing remain incomplete.
- For changes involving time, cancellation or money, test stale responses, duplicate taps, background cleanup, auth transitions, error envelopes and server confirmation with disposable fixtures. Validate both the tab and stack callers when changing routes.
