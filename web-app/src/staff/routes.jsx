import { Route } from 'react-router-dom';
import StaffSessionProvider from './auth/StaffSessionProvider';
import StaffLoginPage from './auth/StaffLoginPage';
import StaffSetupPage from './auth/StaffSetupPage';
import { RequireStaffSession, StaffFeatureAccess, StaffUnavailable } from './auth/StaffAccess';
import StaffLayout from './layout/StaffLayout';
import StaffRedirect from './components/StaffRedirect';
import StaffDashboardPage from './features/dashboard/StaffDashboardPage';
import StaffProfilePage from './features/profile/StaffProfilePage';
import StaffMenuPage from './features/cafe-management/StaffMenuPage';
import StaffCafeOverviewPage from './features/cafe-management/StaffCafeOverviewPage';
import StaffCafeReportsPage from './features/cafe-management/StaffCafeReportsPage';
import StaffIncomingOrdersPage from './features/order-management/views/pages/StaffIncomingOrdersPage';
import StaffWalkInOrderPage from './features/order-management/views/pages/StaffWalkInOrderPage';
import StaffOrderHistoryPage from './features/order-management/views/pages/StaffOrderHistoryPage';
import StaffCafeTransactionsPage from './features/order-management/views/pages/StaffCafeTransactionsPage';
import StaffInventoryProvider from './features/inventory-management/viewmodels/StaffInventoryProvider';
import OverviewPage from './features/inventory-management/views/pages/OverviewPage';
import RawMaterialsPage from './features/inventory-management/views/pages/RawMaterialsPage';
import RecipesPage from './features/inventory-management/views/pages/RecipesPage';
import PurchasesPage from './features/inventory-management/views/pages/PurchasesPage';
import StockPage from './features/inventory-management/views/pages/StockPage';
import WastagePage from './features/inventory-management/views/pages/WastagePage';
import AlertsPage from './features/inventory-management/views/pages/AlertsPage';
import ReportsPage from './features/inventory-management/views/pages/ReportsPage';
import { staffFeatures } from './staffMenu';

const views = {
  'cafe-overview': StaffCafeOverviewPage,
  'cafe-menu': StaffMenuPage,
  'cafe-orders': StaffIncomingOrdersPage,
  'cafe-pos': StaffWalkInOrderPage,
  'cafe-history': StaffOrderHistoryPage,
  'cafe-transactions': StaffCafeTransactionsPage,
  'cafe-reports': StaffCafeReportsPage,
  'inventory-overview': OverviewPage,
  'inventory-materials': RawMaterialsPage,
  'inventory-recipes': RecipesPage,
  'inventory-purchases': PurchasesPage,
  'inventory-stock': StockPage,
  'inventory-wastage': WastagePage,
  'inventory-alerts': AlertsPage,
  'inventory-reports': ReportsPage,
};

function staffRoutesFor(group) {
  return staffFeatures.filter(feature => feature.group === group).map(feature => {
    const View = views[feature.id];
    const page = group === 'inventory' ? <StaffInventoryProvider page={feature.page}><View /></StaffInventoryProvider> : <View />;
    return <Route key={feature.id} path={feature.page}
      element={<StaffFeatureAccess feature={feature}>{page}</StaffFeatureAccess>} />;
  });
}

export function getStaffRoutes() {
  return (
    <>
      <Route path="/staff" element={<StaffSessionProvider />}>
        <Route path="login" element={<StaffLoginPage />} />
        <Route path="setup" element={<StaffSetupPage />} />
        <Route element={<RequireStaffSession />}>
          <Route element={<StaffLayout />}>
            <Route index element={<StaffRedirect to="/staff/dashboard" />} />
            <Route path="dashboard" element={<StaffDashboardPage />} />
            <Route path="profile" element={<StaffProfilePage />} />
            <Route path="cafe">
              <Route path="walk-in" element={<StaffRedirect to="/staff/cafe/pos" />} />
              {staffRoutesFor('cafe')}
            </Route>
            <Route path="inventory">
              <Route index element={<StaffRedirect to="/staff/inventory/overview" />} />
              {staffRoutesFor('inventory')}
            </Route>
            <Route path="*" element={<StaffUnavailable />} />
          </Route>
        </Route>
      </Route>
      <Route path="/cafe-portal/staff/orders" element={<StaffRedirect to="/staff/cafe/orders" />} />
      <Route path="/cafe-portal/staff/walk-in" element={<StaffRedirect to="/staff/cafe/pos" />} />
      <Route path="/cafe-portal/staff/history" element={<StaffRedirect to="/staff/cafe/history" />} />
      <Route path="/cafe-portal/*" element={<StaffRedirect to="/staff/cafe/orders" />} />
    </>
  );
}
