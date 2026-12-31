import { Route } from 'react-router-dom';
import AdminSessionProvider from '../admin/auth/AdminSessionProvider';
import AdministratorPasswordSetupPage from '../admin/features/administrator-accounts/views/AdministratorPasswordSetupPage';
import { getAdminRoutes } from '../admin/routes';
import { getStaffRoutes } from '../staff/routes';
import { getCustomerRoutes } from '../customer/routes';

export function getAppRouteElements() {
  return (
    <>
      {getCustomerRoutes()}
      <Route path="/admin/setup" element={<AdministratorPasswordSetupPage />} />
      <Route path="/admin/reset-credential" element={<AdministratorPasswordSetupPage reset />} />
      <Route element={<AdminSessionProvider />}>
        {getAdminRoutes()}
      </Route>
      {getStaffRoutes()}
    </>
  );
}
