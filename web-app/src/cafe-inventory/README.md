# Module 05 – Cafe Inventory & Profit Analysis (Staff Dashboard)

Web-app only (React + Tailwind v4 + lucide-react + react-router-dom). **Interface work only**:
all data is in memory (demo seed) so every screen, form and validation works without the backend.
Nothing outside this folder was changed.

## How to add it to the web-app (2 lines in `src/App.jsx`)

```jsx
import { getCafeInventoryRoutes } from './cafe-inventory';      // 1. import

<Routes>
  ...existing routes...
  {getCafeInventoryRoutes()}                                      {/* 2. add inside <Routes> */}
</Routes>
```

Then open **http://localhost:5173/staff/inventory** (change `BASE_PATH` in `config/moduleConfig.js` to mount elsewhere).
No new npm packages are needed. It uses the `adm-*` colour tokens that already exist in `src/index.css`.

## Screens (staff sidebar)

| Screen | Use cases covered |
|---|---|
| Overview | Inventory dashboard, inventory summary, alerts, usage, profit snapshot |
| Raw materials | View / search / add / edit / deactivate, categories, measurement units, material details |
| Recipes | Create / update / remove recipe, add materials + quantities, calculate required ingredients, cost + margin |
| Purchases | Record purchase (multi-item), add purchased stock, purchase history + details |
| Stock & movements | Current stock, manual adjustments, movement history, order-based deduction (with duplicate prevention) |
| Wastage | Record wastage (reduces stock), wastage cost, reasons |
| Alerts & expiry | Low-stock alerts, near-expiry / expired materials, acknowledge, minimum levels, expiry warning window |
| Profit analysis | Revenue, ingredient cost (from recipes), gross / net profit, item margins, P&L, cost breakdowns |
| Cafe expenses | Monthly and one-time expenses feeding net profit |
| Reports | Stock, purchase, wastage, movement and profit reports with CSV export and print |

## Folder structure (MVVM, same as the rest of web-app)

```
cafe-inventory/
  index.js                  exports getCafeInventoryRoutes()
  routes.jsx                route definitions
  config/moduleConfig.js    BASE_PATH, menu, reason lists
  models/                   seedData, salesData, profitCalc, inventoryHelpers
  viewmodels/               InventoryProvider (all state + actions), useInventory, useProfitAnalysis, useReports
  views/layout/             CafeStaffLayout (sidebar + header)
  views/components/         ui.jsx, charts.jsx
  views/pages/              one file per screen
```

## Connecting to the backend later

All writes go through `viewmodels/InventoryProvider.jsx` (`actions.*`). Replace the `setDb(...)` bodies with Axios
calls (`src/shared/services/api/apiClient.js`) and keep the same action names; the views do not change.
Suggested endpoints: `/inventory/materials`, `/inventory/recipes`, `/inventory/purchases`, `/inventory/stock/adjustments`,
`/inventory/wastage`, `/inventory/alerts`, `/inventory/expenses`, `/inventory/reports/*`.

## Things that come from other modules (not built here)

- **Cafe menu items and cafe sales** come from Module 04. Here they are demo data (`models/seedData.js`, `models/salesData.js`).
- **Order-based deduction** is triggered by Module 04 when an order is confirmed. The "Order deduction" tab simulates it.
- **Login / roles**: the staff name is a placeholder in `config/moduleConfig.js` (`CURRENT_STAFF`).
