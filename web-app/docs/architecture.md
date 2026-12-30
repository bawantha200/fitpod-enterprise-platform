# FitPod Web Application Architecture

FitPod is a single JavaScript React application built with Vite. Route ownership follows the three portal roles. **Customer** owns the public website, wallet, and Café ordering experience. **Admin** owns Gym and Café administration and Staff management. **Staff** owns operational work across Café and Inventory, with access determined by effective permissions.

## Source structure

```text
web-app/src/
├── App.jsx, main.jsx, index.css
├── routing/
│   ├── AppRoutes.jsx
│   └── routeElements.jsx
├── admin/
│   ├── adminCafePaths.js, routes.jsx
│   ├── auth/, components/, layout/
│   └── features/
│       ├── audit-logs/, booking-management/, booking-pricing/
│       ├── cafe-management/, dashboard/, inventory-finance/
│       ├── order-management/, page-settings/, pod-management/
│       └── promotion-management/, reports/, staff-management/, user-management/
├── customer/
│   ├── auth/, components/, layout/, routes.jsx
│   └── features/{cafe-storefront,wallet,website}/
├── staff/
│   ├── auth/, components/, layout/, routes.jsx, staffMenu.js
│   └── features/{cafe-management,dashboard,inventory-management,order-management,profile}/
└── shared/
    ├── components/, constants/, fixtures/, models/
    └── services/, utils/
```

Public images and icons are served from `web-app/public`. Features use the folders they need. Views render data and invoke ViewModel actions. ViewModels coordinate workflow state and service calls. Models hold validation and pure calculations. Services own HTTP contracts and response mapping. Shared code contains utilities, contracts, and components that serve more than one portal. Server APIs enforce permissions, prices, availability, and other business rules.

## Routing and session boundaries

`App.jsx` owns the browser router. `routing/routeElements.jsx` composes each portal's route group, and `routing/AppRoutes.jsx` renders it.

The shared Admin layout uses the effective grants returned by `/api/admin/auth/me`.
The frontend permission policy gates navigation and page mounting. Both Admin
roles use the same Gym and Café dashboard routes. Accounts with full business
dashboard access keep the existing dashboards. Scoped accounts use only the
Phase 02 monitoring projections and the permitted pod maintenance action.
Session restoration and refresh re-read identity. A change to the session,
role, or grants remounts the Admin workspace and clears its view state.

| Portal | Routes and behavior |
| --- | --- |
| Customer | `CustomerLayout` wraps the public website, `/cafe`, `/cafe-order/*`, `/wallet`, and `/login`. The website-content boundary wraps the public pages and the primary wallet route. Customer Café uses the public catalogue API and a route-scoped cart. Checkout displays an unavailable state. |
| Admin | One `AdminSessionProvider` and `AdminLayout` serve both Gym and Café workspaces. Admin Café uses `/admin/cafe/menu`, `/admin/cafe/categories`, `/admin/orders`, and `/admin/reports/cafe`. Staff Management and Roles & Permissions are at `/admin/staff` and `/admin/roles`. |
| Staff | `/staff/login` and `/staff/setup` belong to the Staff session boundary. `RequireStaffSession` protects the Staff layout, and `StaffFeatureAccess` checks feature permissions. `staffMenu.js` groups the operational routes and hides groups with no permitted entries. Menu & Availability is the qualified operational feature. |

Legacy `/cafe-portal/admin/*` URLs pass through the Admin guard before redirecting. Legacy Staff order, walk-in, and history URLs redirect to the corresponding protected Staff routes. These redirects preserve query strings and fragments. `/staff/inventory` redirects to the Inventory overview. Admin, Customer, and Staff credentials retain separate authentication contexts.

## Operational scope

- Published website content uses the shared website-content contract. Preserve its content keys, validators, defaults, and Admin draft keys.
- Admin Booking and Café management use the existing Admin session. Admin Café menu and category management use the protected catalogue API. Public catalogue requests use a guest adapter. Admin order and report views continue to use their existing fixture-backed services.
- Staff Menu & Availability uses the operational Staff API. The Staff order and inventory implementations remain available as unmounted developer drafts. Admin Finance drafts live under `admin/features/inventory-finance` and remain unmounted. Other protected Staff feature routes display an unavailable state.
- Shared database Staff APIs and expanded writers are disabled by default. The working implementation was qualified against disposable PostgreSQL. Deploying the frontend or starting the normal backend leaves the existing Admin, Customer, Booking, Wallet, and public Café APIs available through their existing paths. Staff-dependent views require the corresponding approved backend activation.

## Verification and release references

Run the frontend production build, ESLint, the suites under `web-app/tests`, and the colocated Café API tests. The Chrome harness covers desktop and mobile navigation. Database-backed browser checks use a separately verified disposable PostgreSQL fixture.

See the [frontend relocation inventory](../../backend/docs/staff-portal-phase-05-2-frontend-inventory.md) for the historical move record and the [shared migration preparation guide](../../backend/docs/staff-portal-phase-05-2-shared-preparation.md) for database compatibility, activation controls, and rollout checks.
