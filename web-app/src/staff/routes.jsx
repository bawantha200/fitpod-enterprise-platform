import { Route } from 'react-router-dom';
import StaffSessionProvider from './auth/StaffSessionProvider';
import StaffLoginPage from './auth/StaffLoginPage';
import StaffSetupPage from './auth/StaffSetupPage';
import { RequireStaffSession, StaffFeatureAccess, StaffUnavailable } from './auth/StaffAccess';
import StaffLayout from './layout/StaffLayout';
import StaffRedirect from './components/StaffRedirect';
import StaffDashboardPage from './features/dashboard/StaffDashboardPage';
import StaffProfilePage from './features/profile/StaffProfilePage';
import CafePlaceholderPage from './features/cafe-management/CafePlaceholderPage';
import StaffMenuPage from './features/cafe-management/StaffMenuPage';
import { staffFeatures } from './staffMenu';

const views = { 'cafe-menu': <StaffMenuPage /> };

function staffRoutesFor(group) {
  return staffFeatures.filter(feature => feature.group === group).map(feature => (
    <Route key={feature.id} path={feature.page}
      element={<StaffFeatureAccess feature={feature}>{views[feature.id] ?? <CafePlaceholderPage feature={feature} />}</StaffFeatureAccess>} />
  ));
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
