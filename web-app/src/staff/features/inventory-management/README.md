# Module 05 – Cafe Inventory & Profit Analysis (Staff Dashboard)

The unified Staff Portal mounts these layouts under `/staff/inventory` and checks each feature's permissions. `StaffInventoryProvider.jsx` supplies the unavailable state while Inventory has no backend integration. Filters and forms stay available for UI work. Saving, stock deduction, and report export require real data or API support. Recipes reads the Café catalogue when the Staff session has the menu-read permission.

The original in-memory provider and fixture models are retained for module development and stay outside the mounted Staff routes. The Profit and Expenses drafts remain under `src/admin/features/inventory-finance`.
No new npm packages are needed. It uses the `adm-*` colour tokens that already exist in `src/index.css`.

## Draft screens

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
inventory-management/
  config/moduleConfig.js    canonical base path and reason lists
  models/                   seedData, salesData, profitCalc, inventoryHelpers
  viewmodels/               InventoryProvider (all state + actions), useInventory, useProfitAnalysis, useReports
  views/components/         ui.jsx, charts.jsx
  views/pages/              one file per screen
```

## Connecting to the backend later

Replace the unavailable dataset in `viewmodels/StaffInventoryProvider.jsx` with permission-scoped Staff API results. Wire each action to its authenticated Staff endpoint and enable its control only when that action is implemented and permitted. The original provider documents the existing business rules and form contracts.
Suggested endpoints: `/inventory/materials`, `/inventory/recipes`, `/inventory/purchases`, `/inventory/stock/adjustments`,
`/inventory/wastage`, `/inventory/alerts`, `/inventory/expenses`, `/inventory/reports/*`.

## Things that come from other modules (not built here)

- **Café menu items** come from the Staff catalogue. Sales and ingredient usage still require order and inventory APIs.
- **Order-based deduction** retains its form and ingredient table. It cannot submit a stock change without the inventory API.
- **Login and roles**: Staff identity and effective permissions come from the unified Staff session. A future integration must use the verified actor for persisted activity.
