import { Route } from 'react-router-dom';
import AdminSessionProvider from '../admin/auth/AdminSessionProvider';
import { getAdminRoutes } from '../admin/routes';
import { getStaffRoutes } from '../staff/routes';
import WalletPage from '../customer/features/wallet/views/pages/WalletPage';
import { getCustomerRoutes } from '../customer/routes';

export function getAppRouteElements() {
  return (
    <>
      {getCustomerRoutes()}
      <Route element={<AdminSessionProvider />}>
        {getAdminRoutes()}
      </Route>
      <Route path="/wallet" element={<WalletPage />} />
      {getStaffRoutes()}
    </>
  );
}
