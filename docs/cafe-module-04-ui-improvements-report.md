# Café Module 04 UI and POS Report

**Date:** 2026-12-23  
**Branch:** `Prabhashi`

## Scope

The public Café homepage at `/cafe` and the already-authenticated customer ordering flow at `/cafe-order` remain separate. This work did not change login, authentication, role routing, Staff/Admin login, sessions, tokens or RBAC.

## Public Café homepage

`web-app/src/customer/features/cafe-storefront/views/pages/CafePage.jsx` now follows the attached homepage reference with a charcoal background, lime accents, a large food hero, an introduction section, a dynamic menu section, a café atmosphere image, a final call to action and the existing site footer. It has responsive layouts and image fallbacks.

The page reuses `useCafeMenuViewModel`, the existing public Café menu API and `MenuItemImage`. Menu category filters, item names, descriptions, prices and menu images use the returned catalogue. The page does not contain order controls; its calls to action lead to `/cafe-order`.

The homepage links in the desktop and mobile customer home views lead to `/cafe`. The customer ordering layout links to Café home, ordering, My Orders, Cart and the existing Wallet route.

## Staff Café POS

The existing POS route is `/staff/cafe/pos`, already listed in the Staff Café navigation. The Staff portal shell provides its navigation sidebar and responsive mobile drawer.

`StaffWalkInOrderPage` now presents a counter workspace with searchable live products, category tabs, an order summary, a review step and a saved-order confirmation. Menu cards reuse the existing image renderer. The view model uses the actual menu UUIDs and quantities and submits through the existing `cafeStaffOrderApi`, which calls the operational Staff cookie transport. The backend validates the request, recalculates prices from the catalogue, creates the walk-in order and returns its reference, status, items and total. The confirmation displays those returned values.

The POS does not process or verify payment, deduct wallet funds, apply inventory changes, or claim that payment succeeded. Payment selection/recording was not added because the current Staff walk-in endpoint has no payment-method contract. The backend creates the walk-in order in its existing `accepted` status; the confirmation presents the returned status.

No backend code or Staff authentication/RBAC code was changed. The existing backend contract is `POST /api/staff/cafe/orders/walk-in`, guarded by the operational Staff cookie/session and `cafe.orders.create_walk_in`. Menu reads use the corresponding protected Staff catalogue paths.

## Staff overview, reports and remaining POS screens

- Staff Café Overview already reads the real item and category counts through the Staff catalogue API and shows loading, retry and error states. The screen is behind `RequireStaffSession`, so the catalogue request begins after the Staff route has a session. The intermittent failure cannot be attributed to a Café request race from the current code: the local backend was not listening, and the approved database preflight failed its TLS identity check. A live request trace is required to diagnose any failure after those prerequisites are corrected.
- The catalogue hook now handles menu and category responses independently. If one endpoint fails, the successful endpoint's data remains available; each failure has its own message and retry control. This prevents a category-read failure from hiding a successfully loaded menu in the Overview or Counter.
- The backend has an Admin report endpoint, but no Staff-authorized report endpoint. The Staff report UI therefore remains an unavailable placeholder for sales and order metrics. Calling the Admin endpoint from Staff would violate the existing authorization boundary. A Café report route and query integration through the operational Staff RBAC extension point is needed before Staff daily/weekly/monthly/custom reports, category/source filters, CSV export, and sales-by-item can be real.
- The existing report API is `GET /api/cafe/admin/reports`. It requires `from` and `to` timezone-qualified ISO timestamps, `periodType` (`daily`, `weekly`, `monthly`, `custom`), `granularity` (`hour`, `day`, `week`, `month`), `periodLabel`, and IANA `timeZone`; optional filters are UUID `categoryId` and `orderType` (`mobile` or `walk_in`). Its response is `{ success: true, data: report }`; the frontend expects `summary`, `trend`, and `orders`. A Staff version must reuse the Café report service and response shape behind the existing Staff cookie plus an owner-approved report permission. No Admin endpoint should be called by Staff.
- The existing `/staff/cafe/orders` screen is the real Order Queue, backed by Staff order list, detail, and status endpoints. It is not a separate Transactions screen.
- The Queue now shows status counts from the returned active order list. Existing status filters, order details, server-backed status actions, loading/error/retry and empty states remain in use.
- There is no Staff transaction/payment-history API or receipt contract. No Transactions screen, payment status, cashier payment method, receipt, or download was added because the Payment-owned source of truth and authorized endpoint are absent.
- The Café order API has no discount/promotion contract. Current totals are derived from menu prices and quantities, and the backend recalculates the walk-in total. No discount was invented or applied.
- No approved persistent object-storage provider or authorized upload endpoint was found. The Admin menu continues to use image URLs; device upload needs an approved storage provider, backend upload/signing contract, validation and lifecycle policy.

### Remaining contracts

- **Staff Reports:** reuse the existing report query and response contract above through an operational Staff route. The Staff route owner must expose the Café report controller/service at a route such as `/api/staff/cafe/reports` and enforce an explicitly approved existing Staff reporting grant. No Staff report endpoint currently exists, so no endpoint path or grant is treated as active until that owner approves and registers it.
- **Transactions and receipts:** Payment must provide an authorized Staff-readable transaction/receipt API with order reference, payment transaction reference, recorded method, authoritative status, amount, timestamps, cashier identity when available, and printable/downloadable receipt data. Café must not infer any payment field from order status.
- **Discounts:** the owner must provide the applicable Café pricing/promotion rule contract and server-authoritative discounted line/summary values. The current walk-in API accepts menu item UUIDs and quantities and returns the saved order total; it has no discount fields.
- **Image upload:** infrastructure must approve a persistent object-storage provider, upload authorization/expiry model, type/size validation, returned persistent URL or object identifier, deletion/replacement lifecycle, and configuration ownership. Until then, image URL entry is the supported path.

## Verification

- Full web test suite (`node --test tests/*.test.js`): **149 passed, 0 failed, 0 skipped, 0 cancelled**. This includes public menu, Staff order adapter, route and Staff navigation coverage.
- `npm.cmd run lint`: passed.
- `npm.cmd run build`: passed. Vite reports the existing bundle chunk size advisory.
- `git diff --check`: passed (Git reports a line-ending conversion warning for `CafePage.jsx`).
- During this agent verification attempt, no backend listener was found on port 5001. The read-only Café preflight stopped before connecting because its separate `TEST_DATABASE_URL` target did not use `sslmode=verify-full` (`TARGET_IDENTITY_REJECTED`). This result did not test or disprove the application's primary `DATABASE_URL` connection. The owner has since manually confirmed that the normal backend/database works, including menu/category saves, public/Staff menu display, POS submissions, persisted orders, and Café Reports. No schema query or write was run by the preflight attempt; independent live verification by this agent remains outstanding.
- No manual browser check was possible against a running backend.

## Dependencies and limitations

- Real catalogue data and saved POS orders require the backend to be running with an approved non-production database and the applicable Café schema migration already reviewed and applied by its owner. This work did not run or register a migration.
- Before startup, the approved non-production database target must be configured with verified TLS (`sslmode=verify-full`) and pass `backend/scripts/cafe-schema-preflight.cjs`. The current local target failed that identity gate, so backend startup and browser/API testing remain blocked.
- Staff POS access requires an existing Staff session with the permissions already required by `/staff/cafe/pos`; no role or permission changes were made.
- Product photos require valid `imageUrl` values from the Admin-managed catalogue. Broken URLs use the existing menu-image fallback.
- The public editorial photos reuse image sources already present in FitPod website content. Their remote availability was not tested because no browser/backend session was available.
- Device image upload remains outside this work. It needs an approved persistent object-storage provider and an authorized backend upload contract.

No files were staged, committed or pushed.
