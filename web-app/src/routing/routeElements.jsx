import { Route } from 'react-router-dom';
import AdminSessionProvider from '../admin/auth/AdminSessionProvider';
import { getAdminRoutes } from '../admin/routes';
import { getStaffRoutes } from '../staff/routes';
import { getCustomerRoutes } from '../customer/routes';

export function getAppRouteElements() {
  return (
    <>
      {getCustomerRoutes()}
      <Route element={<AdminSessionProvider />}>
        {getAdminRoutes()}
      </Route>
      {getStaffRoutes()}
    </>
  );
}
