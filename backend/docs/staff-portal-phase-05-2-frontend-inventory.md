# Phase 05.2 Café frontend consolidation

Paths below are relative to `web-app/src/`. Customer Café and Admin management were already in their own feature directories. Shared Café models, components and fixture services remain under `shared/`. Staff order and inventory drafts remain unmounted. The two financial drafts stay unmounted under Admin ownership.

## Relocated

| Before | After |
| --- | --- |
| `cafe/features/order-management/views/pages/StaffWalkInOrderPage.jsx` | `staff/features/order-management/views/pages/StaffWalkInOrderPage.jsx` |
| `cafe/features/order-management/views/pages/StaffOrderHistoryPage.jsx` | `staff/features/order-management/views/pages/StaffOrderHistoryPage.jsx` |
| `cafe/features/order-management/views/pages/StaffIncomingOrdersPage.jsx` | `staff/features/order-management/views/pages/StaffIncomingOrdersPage.jsx` |
| `cafe/features/order-management/views/components/WalkInOrderSummary.jsx` | `staff/features/order-management/views/components/WalkInOrderSummary.jsx` |
| `cafe/features/order-management/views/components/WalkInMenuItemCard.jsx` | `staff/features/order-management/views/components/WalkInMenuItemCard.jsx` |
| `cafe/features/order-management/views/components/ReviewWalkInOrderDialog.jsx` | `staff/features/order-management/views/components/ReviewWalkInOrderDialog.jsx` |
| `cafe/features/order-management/views/components/RejectOrderDialog.jsx` | `staff/features/order-management/views/components/RejectOrderDialog.jsx` |
| `cafe/features/order-management/views/components/OrderCard.jsx` | `staff/features/order-management/views/components/OrderCard.jsx` |
| `cafe/features/inventory-management/views/pages/WastagePage.jsx` | `staff/features/inventory-management/views/pages/WastagePage.jsx` |
| `cafe/features/inventory-management/views/pages/StockPage.jsx` | `staff/features/inventory-management/views/pages/StockPage.jsx` |
| `cafe/features/inventory-management/views/pages/ReportsPage.jsx` | `staff/features/inventory-management/views/pages/ReportsPage.jsx` |
| `cafe/features/inventory-management/views/pages/RecipesPage.jsx` | `staff/features/inventory-management/views/pages/RecipesPage.jsx` |
| `cafe/features/inventory-management/views/pages/RawMaterialsPage.jsx` | `staff/features/inventory-management/views/pages/RawMaterialsPage.jsx` |
| `cafe/features/inventory-management/views/pages/PurchasesPage.jsx` | `staff/features/inventory-management/views/pages/PurchasesPage.jsx` |
| `cafe/features/inventory-management/views/pages/ProfitPage.jsx` | `admin/features/inventory-finance/views/pages/ProfitPage.jsx` |
| `cafe/features/inventory-management/views/pages/OverviewPage.jsx` | `staff/features/inventory-management/views/pages/OverviewPage.jsx` |
| `cafe/features/inventory-management/views/pages/ExpensesPage.jsx` | `admin/features/inventory-finance/views/pages/ExpensesPage.jsx` |
| `cafe/features/inventory-management/views/pages/AlertsPage.jsx` | `staff/features/inventory-management/views/pages/AlertsPage.jsx` |
| `cafe/features/order-management/viewmodels/useWalkInOrderViewModel.js` | `staff/features/order-management/viewmodels/useWalkInOrderViewModel.js` |
| `cafe/features/order-management/viewmodels/useOrderHistoryViewModel.js` | `staff/features/order-management/viewmodels/useOrderHistoryViewModel.js` |
| `cafe/features/order-management/viewmodels/useIncomingOrdersViewModel.js` | `staff/features/order-management/viewmodels/useIncomingOrdersViewModel.js` |
| `cafe/features/inventory-management/README.md` | `staff/features/inventory-management/README.md` |
| `cafe/features/inventory-management/models/seedData.js` | `staff/features/inventory-management/models/seedData.js` |
| `cafe/features/inventory-management/models/salesData.js` | `staff/features/inventory-management/models/salesData.js` |
| `cafe/features/inventory-management/models/profitCalc.js` | `staff/features/inventory-management/models/profitCalc.js` |
| `cafe/features/inventory-management/models/inventoryHelpers.js` | `staff/features/inventory-management/models/inventoryHelpers.js` |
| `cafe/features/inventory-management/views/components/ui.jsx` | `staff/features/inventory-management/views/components/ui.jsx` |
| `cafe/features/inventory-management/views/components/charts.jsx` | `staff/features/inventory-management/views/components/charts.jsx` |
| `cafe/features/inventory-management/config/moduleConfig.js` | `staff/features/inventory-management/config/moduleConfig.js` |
| `cafe/features/inventory-management/viewmodels/useReports.js` | `staff/features/inventory-management/viewmodels/useReports.js` |
| `cafe/features/inventory-management/viewmodels/useProfitAnalysis.js` | `staff/features/inventory-management/viewmodels/useProfitAnalysis.js` |
| `cafe/features/inventory-management/viewmodels/useInventory.js` | `staff/features/inventory-management/viewmodels/useInventory.js` |
| `cafe/features/inventory-management/viewmodels/InventoryProvider.jsx` | `staff/features/inventory-management/viewmodels/InventoryProvider.jsx` |
| `cafe/features/inventory-management/viewmodels/InventoryContext.js` | `staff/features/inventory-management/viewmodels/InventoryContext.js` |

## Removed in this phase

- `cafe/routes.jsx`
- `cafe/CafeStaffRoutes.jsx`
- `cafe/layout/CafeSidebar.jsx`
- `cafe/layout/cafeNavigation.js`
- `cafe/layout/CafeLayout.jsx`
- `cafe/components/PagePlaceholder.jsx`
- `cafe/auth/useCafeSession.js`
- `cafe/auth/StaffDemoRoute.jsx`
- `cafe/auth/cafeStaffPaths.js`
- `cafe/auth/CafeSessionProvider.jsx`
- `cafe/auth/cafeSessionContext.js`
- `cafe/features/inventory-management/views/layout/CafeStaffLayout.jsx`
- `cafe/features/inventory-management/index.js`
- `cafe/features/inventory-management/routes.jsx`

The deleted tracked paths visible elsewhere in Git status predate Phase 05.2. The unified Staff and Admin routers retain the existing legacy URL redirects.
