# Authentication terminology audit

Customer web and mobile use **Sign In**, **Sign Up**, **Sign Out**, and **Continue with Google**. Registration submits with **Create Account**. Internal portals use **Admin Login** and **Staff Login** for the pages, **Log In** and **Log Out** for actions, and **Back to Login** for recovery navigation. Internal invitation and password setup flows retain their existing account terminology. Customer-facing instructions shown in operational tools, such as chatbot guidance and customer sign-in methods, use customer terminology.

## CMS follow-up

The shared source defaults and fallback copy use the new wording. Existing saved and published content retains its configured wording. In Page Settings, review these fields and publish changes through the existing workflow if needed:

- Shared Footer → Discover → the link with ID `login`. Set its label to **Sign In**.
- FAQ → Bookings and Access → **How does private pod booking work?**. Use “Sign in to your FitPod account…” in the answer.
- Review custom navigation, CTA and FAQ copy, plus editable chatbot guest guidance, for any other old customer wording. No production content was queried or modified.

Native screen rendering on a device remains unverified. The mobile tests exercise the sign-in, Google, registration and session flows with test doubles. The responsive browser fixtures verify the web surfaces separately.

## Changed files

- `backend/src/modules/website-content/content/websiteContentDefaults.json`
- `customer-mobile/src/features/payments/paymentRequest.js`
- `customer-mobile/src/services/walletService.js`
- `customer-mobile/src/views/TrackB3Preview.js`
- `customer-mobile/src/views/screens/LoginScreen.js`
- `customer-mobile/src/views/screens/ProfileScreen.js`
- `customer-mobile/src/views/screens/RegistrationScreen.js`
- `customer-mobile/test/trackB2.test.cjs`
- `customer-mobile/tests/mobileArchitecture.test.js`
- `customer-mobile/tests/screenBindings.test.js`
- `web-app/src/admin/auth/AdminLoginPage.jsx`
- `web-app/src/admin/auth/AdminPasswordChangeDialog.jsx`
- `web-app/src/admin/auth/AdminSessionBoundary.jsx`
- `web-app/src/admin/auth/AdminSessionWarning.jsx`
- `web-app/src/admin/features/administrator-accounts/lifecyclePolicy.js`
- `web-app/src/admin/features/administrator-accounts/views/AdministratorPasswordSetupPage.jsx`
- `web-app/src/admin/features/booking-pricing/services/adminBookingPricingApi.js`
- `web-app/src/admin/features/booking-pricing/viewmodels/useBookingPrices.js`
- `web-app/src/admin/features/booking-rules/services/bookingRulesApi.js`
- `web-app/src/admin/features/booking-rules/viewmodels/usePodBookingRules.js`
- `web-app/src/admin/features/chatbot/services/chatbotAdminApi.js`
- `web-app/src/admin/features/page-settings/services/pageSettingsUploadErrors.js`
- `web-app/src/admin/features/page-settings/viewmodels/pageSettingsWorkflow.js`
- `web-app/src/admin/features/pod-management/viewmodels/usePodManagement.js`
- `web-app/src/admin/features/staff-management/services/staffManagementApi.js`
- `web-app/src/admin/features/staff-management/views/StaffManagementPage.jsx`
- `web-app/src/admin/features/user-management/models/userManagementModel.js`
- `web-app/src/admin/layout/AdminLayout.jsx`
- `web-app/src/customer/auth/GoogleSignIn.jsx`
- `web-app/src/customer/auth/LoginPage.jsx`
- `web-app/src/customer/auth/PasswordRecovery.jsx`
- `web-app/src/customer/auth/RegistrationPage.jsx`
- `web-app/src/customer/features/profile/ProfilePage.jsx`
- `web-app/src/customer/features/website/views/pages/FAQPage.jsx`
- `web-app/src/customer/layout/BookingIntentBoundary.jsx`
- `web-app/src/customer/layout/Footer.jsx`
- `web-app/src/customer/layout/PublicCustomerAccount.jsx`
- `web-app/src/routing/AppRoutes.jsx`
- `web-app/src/shared/models/website-content/websiteContentContract.js`
- `web-app/src/staff/auth/StaffLoginPage.jsx`
- `web-app/src/staff/auth/StaffSessionProvider.jsx`
- `web-app/src/staff/auth/StaffSetupPage.jsx`
- `web-app/src/staff/features/inventory-management/viewmodels/StaffInventoryProvider.jsx`
- `web-app/src/staff/features/inventory-management/views/pages/RecipesPage.jsx`
- `web-app/src/staff/features/profile/StaffProfilePage.jsx`
- `web-app/src/staff/layout/StaffLayout.jsx`
- `web-app/tests/adminSession.browser.mjs`
- `web-app/tests/fixtures/publicExperience.mjs`
- `web-app/tests/pageSettingsRecovery.test.js`
- `web-app/tests/unifiedAdminRouting.test.js`
- `docs/authentication-terminology-audit.md`
