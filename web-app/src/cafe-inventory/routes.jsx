import { Navigate, Route } from 'react-router-dom';
import CafeStaffLayout from './views/layout/CafeStaffLayout';
import OverviewPage from './views/pages/OverviewPage';
import RawMaterialsPage from './views/pages/RawMaterialsPage';
import RecipesPage from './views/pages/RecipesPage';
import PurchasesPage from './views/pages/PurchasesPage';
import StockPage from './views/pages/StockPage';
import WastagePage from './views/pages/WastagePage';
import AlertsPage from './views/pages/AlertsPage';
import ProfitPage from './views/pages/ProfitPage';
import ExpensesPage from './views/pages/ExpensesPage';
import ReportsPage from './views/pages/ReportsPage';
import { BASE_PATH } from './config/moduleConfig';

// Call this inside <Routes>:  {getCafeInventoryRoutes()}
export function getCafeInventoryRoutes() {
  return (
    <Route path={BASE_PATH} element={<CafeStaffLayout />}>
      <Route index element={<Navigate to="overview" replace />} />
      <Route path="overview" element={<OverviewPage />} />
      <Route path="materials" element={<RawMaterialsPage />} />
      <Route path="recipes" element={<RecipesPage />} />
      <Route path="purchases" element={<PurchasesPage />} />
      <Route path="stock" element={<StockPage />} />
      <Route path="wastage" element={<WastagePage />} />
      <Route path="alerts" element={<AlertsPage />} />
      <Route path="profit" element={<ProfitPage />} />
      <Route path="expenses" element={<ExpensesPage />} />
      <Route path="reports" element={<ReportsPage />} />
      <Route path="*" element={<Navigate to="overview" replace />} />
    </Route>
  );
}
