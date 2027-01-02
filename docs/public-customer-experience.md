# Public customer experience

The public site and Customer Portal use the same existing customer session store. Public pages remain visible while the store validates a saved session through `GET /api/auth/profile`. Account actions reserve their header space while validation runs. A temporary validation failure offers a retry. Confirmed authorization failure clears customer state. Protected routes still wait for validation, and authenticated visits to Login or Registration use the existing return-path helper to select a supported destination.

## Customer routes

| Action | Route or behavior |
| --- | --- |
| Public navigation | `/`, `/our-pod`, `/about`, `/services`, `/cafe`, `/contact`, and `/faq` |
| Guest sign-in | `/login`. Legacy `/customer/login` forwards to it. |
| Create account | `/register` |
| My FitPod and default post-auth destination | `/customer/home` |
| Booking intent | Guest opens a dialog. Sign-in, registration, and Google return to `/customer/booking/new`. Authenticated customers go directly there. |
| Wallet Balance | `/wallet` |
| Café ordering | `/cafe-order`. Guests sign in with this return path. |
| Confirmed logout | `/`. Protected Customer routes require sign-in again. |

## CTA audit

“Booking intent” below means the shared guest dialog or direct authenticated New Booking navigation. It does not write a booking or place a hold. “CMS labels” means the published payload controls the visible text and the existing action ID or section determines its destination.

| Page and section | Label, source and ownership | Previous destination | Intended and implemented behavior | Authentication | Verification |
| --- | --- | --- | --- | --- | --- |
| Shared header, brand | FitPod, `Header`, CMS brand | `/` | Home | Public | Route and render inspection |
| Shared header, desktop and mobile navigation | Home, Bookings, About Us, Services, Café, Contact Us, CMS navigation labels | `/`, `/our-pod`, `/about`, `/services`, `/cafe`, `/contact` | Same routes. Bookings remains the informational pod page. | Public | Route and render inspection |
| Shared header, booking | Book Your Pod, CMS `bookingCta.label` | `/our-pod` | Booking intent | Required before booking | Chrome with a published label override |
| Shared header, account slot | Log In or customer avatar, static | No action | `/login` or account dropdown | Session-aware | Chrome |
| Account dropdown | My FitPod, static | No action | `/customer/home` | Customer | Chrome |
| Account dropdown | Wallet Balance, static | No action | `/wallet`, with balance and retry states | Customer | Chrome |
| Account dropdown | Log Out, static | No action | Existing secure logout, then Home | Customer | Chrome |
| Home hero and closing section | Book Your Pod and Book Your First Session, CMS `hero.primaryCtaLabel` and `closingCta.buttonLabel` | `/login` | Booking intent | Required before booking | Chrome hero and source inspection of closing action |
| Home hero | Explore FitPod, CMS `hero.secondaryCtaLabel` | `#about` | Same in-page section | Public | Source inspection |
| Home features | Explore Our Pod, CMS `ourPod.ctaLabel` | `/login` | `/our-pod` | Public | Source inspection |
| Home Café section | Explore Our Café, CMS `cafe.ctaLabel` | `/cafe` | Same public browse route | Public | Source and Café Chrome checks |
| About hero and Café section | Explore Our Pod and Café, CMS section labels | `/our-pod`, `/cafe` | Same informational routes | Public | Source inspection |
| About closing section | Book Your Pod, CMS `closingCta.buttonLabel` | `/login` | Booking intent | Required before booking | Chrome |
| Services closing section | Book Your Pod, CMS `closingCta.buttonLabel` | `/login` | Booking intent | Required before booking | Chrome |
| Our Pod, Built Around You and closing section | Book Your Pod, CMS `builtAroundYou.ctaLabel` and `closingCta.buttonLabel` | `/login` | Booking intent | Required before booking | Chrome first action and source inspection of closing action |
| Café hero and introduction | Explore menu, static | `#cafe-menu` | Same in-page catalogue | Public | Chrome catalogue render and source inspection |
| Café experience and closing section | Explore Our Drinks and Explore Our Menu, CMS `cafeExperience.ctaLabel` and `closingCta.buttonLabel` | Login with ordering return path | `#cafe-menu`, matching browsing labels | Public | CMS render test and source inspection |
| Café hero and menu header | Order now, static | Login with ordering return path, or automatic redirect for signed-in visits | Direct ordering for customers. Guests retain ordering return path via Login. | Customer | Chrome and CMS render test |
| Café catalogue | Search, categories, item details, retry and clear filters, static | Local interactions | Same browsing interactions. Cart and purchases stay in ordering portal. | Public | Existing catalogue render and ordering regressions |
| Contact details | Phone and email, CMS `contactDetails` | Plain text | Valid published values provide `tel:` and `mailto:` links. Placeholder values remain noninteractive. | Public | Source inspection |
| Contact form | Send Message, CMS `formContent.submitLabel` | Silent no-op | Explicit delivery-unavailable feedback. No backend sender exists in the inspected implementation. | Public | Source inspection |
| Contact social links | Camera and User, static | `#` placeholders | Removed placeholder actions. Actual social destinations are unresolved. | Public | Source inspection |
| Contact location and FAQs | Location copy, questions and Explore All FAQs, CMS | Map placeholder, local disclosure and `/faq` | Same disclosures and FAQ route. The map still needs a confirmed destination. | Public | Source inspection |
| FAQ | Category filters, question disclosures and Contact Us, static controls and CMS `contactCta.buttonLabel` | Local state and `/contact` | Same actions, with public Contact accessible to guests | Public | CMS render test and source inspection |
| Shared footer | Brand, Explore, Discover and Get in Touch, CMS IDs and labels | Existing public routes, Login and booking via `/our-pod` | Same informational routes and Login. Booking uses booking intent. | Mixed | CMS render test and source inspection |
| Floating customer tools | Wallet and support, static | Wallet based on stored token and existing chatbot | Wallet shortcut uses confirmed customer state. Existing chatbot behavior stays in place. | Wallet requires customer | Source inspection |
| Registration legal footer | Privacy policy and Terms & conditions, static | Unavailable text | Still unavailable. No destination can be inferred. | Public | Source inspection |

## CMS and wallet

Published labels, supported navigation IDs, shared branding and images continue through the validated public CMS reader. Booking intent is determined by the source section or validated action ID, independent of wording. The audited booking fields store labels, not editable destinations. The booking dialog uses the published Our Pod hero image when present and a local FitPod-managed-site image fallback. There is no schema or publishing workflow change.

The wallet card reads the existing authenticated `GET /api/wallet` endpoint each time the menu opens or the customer retries. It makes no background polling requests. Closing the menu or changing accounts cancels in-flight reads. Results are also checked against the initiating session, and a genuine zero is distinct from an unavailable balance. Returning from a booking, order or top-up and reopening the menu reads the current balance. Logout delegates to the existing customer service, including its Café cart cleanup.

## Isolated local review

From `web-app`, set `FITPOD_CHROME_BINARY` to the installed Chrome executable and run:

```powershell
node tests/customerLayout.browser.mjs "$env:TEMP/FitPod-public-review" dev cold 1440 public
```

The runner uses a temporary browser profile and a loopback server that mocks application API requests. Images are written to `dev-cold-1440` under the requested output directory. This review does not create real accounts, bookings, holds, orders or payments.

## Verification and readiness

- Focused frontend run passed 37 tests, with zero failures or skips. It covered customer session handling, safe return paths, Google SDK integration, CMS, wallet activity, booking and profile logic, and Café route boundaries.
- The isolated Chrome suite passed 100 checks at 320, 375, 390, 768, 1024, 1440 and 1920 px and captured seven screenshots. It covered login, registration, mocked Google sign-in, refresh and new-tab restoration, expiry and revocation, logout failure and recovery, wallet loading and account switching, public Café browsing and order entry, and booking intent without holds. It also checked responsive positioning, long identity content, keyboard traversal, Escape, backdrop and outside dismissal, focus restoration, and reduced motion. The public site's existing dark palette was retained.
- Focused ESLint passed. The production build passed with Vite's large-chunk warning. The parallel test run also logged a Vite dev WebSocket port warning without failing tests.

The implementation is ready for isolated local review. Production publishing and live-provider verification are outside the evidence from this run. Contact-form delivery and confirmed social, map and registration legal destinations remain unresolved.

## Modified files

Paths below are relative to `web-app/`.

- Session and routes: `src/customer/auth/LoginPage.jsx`, `src/customer/auth/returnPath.js`, `src/customer/auth/useCustomerSession.js`, `src/customer/routes.jsx`, `src/routing/AppRoutes.jsx`.
- Public navigation and booking: `src/customer/layout/Header.jsx`, `Footer.jsx`, `WebsiteLayout.jsx`, `PublicCustomerAccount.jsx`, `publicAccount.css`, `BookingAction.jsx`, `BookingIntentBoundary.jsx`, `bookingIntent.js`.
- Website CTA integrations in `src/customer/features/website/views/pages/`: `HomePage.jsx`, `AboutUsPage.jsx`, `OurPodPage.jsx`, `ServicesPage.jsx`, `ContactUsPage.jsx`.
- Café and wallet: `src/customer/features/cafe-storefront/views/pages/CafePage.jsx`, `src/customer/features/cafe-storefront/views/components/CafePresentation.jsx`, `src/customer/features/wallet/services/walletService.js`, `src/customer/components/CustomerFloatingActions.jsx`.
- Verification: `tests/customerLayout.browser.mjs`, `tests/fixtures/publicExperience.mjs`, `tests/customerReturnPath.test.js`, `tests/cafeOrdering.test.js`, `tests/websiteContentIntegration.test.js`.

This report is `docs/public-customer-experience.md`.
