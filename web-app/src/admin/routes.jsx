import { Navigate, Route, useLocation } from 'react-router-dom';
import AdminLayout from './layout/AdminLayout';
import AdminWorkspaceEntry from './layout/AdminWorkspaceEntry';
import { AdminLoginEntry, RequireAdminSession } from './auth/AdminSessionBoundary';
import AdminLoginPage from './auth/AdminLoginPage';
import GymDashboardPage from './features/dashboard/views/pages/DashboardPage';
import CafeDashboardPage from './features/dashboard/views/pages/CafeDashboardPage';
import ComingSoonPage from './layout/ComingSoonPage';
import PodManagementPage from './features/pod-management/views/pages/PodManagementPage';
import BookingManagementPage from './features/booking-management/views/pages/BookingManagementPage';
import UserManagementPage from './features/user-management/views/pages/UserManagementPage';
import StaffManagementPage from './features/staff-management/views/StaffManagementPage';
import AdministratorAccountsPage from './features/administrator-accounts/views/AdministratorAccountsPage';
import RolesPermissionsPage from './features/staff-management/views/RolesPermissionsPage';
import PromotionManagementPage from './features/promotion-management/views/pages/PromotionManagementPage';
import AuditLogsPage from './features/audit-logs/views/pages/AuditLogsPage';
import PageSettingsPage from './features/page-settings/views/pages/PageSettingsPage';
import BookingPricesPage from './features/booking-pricing/views/pages/BookingPricesPage';
import BookingRulesPage from './features/booking-rules/views/pages/BookingRulesPage';
import LegacyCafeAdminRedirect from './layout/LegacyCafeAdminRedirect';
import CafeManagementLayout from './features/cafe-management/views/components/CafeManagementLayout';
import AdminMenuPage from './features/cafe-management/views/pages/AdminMenuPage';
import AdminCategoriesPage from './features/cafe-management/views/pages/AdminCategoriesPage';
import AdminOrdersPage from './features/order-management/views/pages/AdminOrdersPage';
import AdminReportsPage from './features/reports/views/pages/AdminReportsPage';
import ChatbotManagementPage from './features/chatbot/views/ChatbotManagementPage';

function LegacyAvailabilityRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('view', 'schedule');
  return <Navigate replace to={{ pathname: '/admin/bookings', search: params.toString() }} />;
}

export function getAdminRoutes() {
  return (
    <>
      <Route path="/admin">
        <Route element={<AdminLoginEntry />}>
          <Route path="login" element={<AdminLoginPage />} />
        </Route>
        <Route element={<RequireAdminSession />}>
          <Route element={<AdminLayout />}>
            <Route index element={<AdminWorkspaceEntry />} />
            <Route path="dashboard" element={<GymDashboardPage />} />
            <Route path="pods" element={<PodManagementPage />} />
            <Route path="pricing" element={<BookingPricesPage />} />
            <Route path="booking-rules" element={<BookingRulesPage />} />
            <Route path="bookings" element={<BookingManagementPage />} />
            <Route path="availability" element={<LegacyAvailabilityRedirect />} />
            <Route path="users" element={<UserManagementPage />} />
            <Route path="staff" element={<StaffManagementPage />} />
            <Route path="administrator-accounts" element={<AdministratorAccountsPage />} />
            <Route path="administrator-accounts/approvals" element={<AdministratorAccountsPage approvals />} />
            <Route path="administrator-accounts/approvals/:approvalId" element={<AdministratorAccountsPage approvals />} />
            <Route path="administrator-accounts/:id" element={<AdministratorAccountsPage />} />
            <Route path="roles" element={<RolesPermissionsPage />} />
            <Route path="promotions" element={<PromotionManagementPage />} />
            <Route path="notifications" element={<PromotionManagementPage notificationsOnly />} />
            <Route path="page-settings" element={<PageSettingsPage />} />
            <Route path="chatbot" element={<ChatbotManagementPage />} />
            <Route path="audit-logs" element={<AuditLogsPage />} />
            <Route path="cafe/dashboard" element={<CafeDashboardPage />} />
            <Route path="cafe" element={<CafeManagementLayout />}>
              <Route index element={<AdminWorkspaceEntry to="/admin/cafe/menu" />} />
              <Route path="menu" element={<AdminMenuPage />} />
              <Route path="categories" element={<AdminCategoriesPage />} />
            </Route>
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route path="reports/cafe" element={<AdminReportsPage />} />
            <Route path="*" element={<ComingSoonPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="/cafe-portal/admin/*" element={<RequireAdminSession />}>
        <Route path="*" element={<LegacyCafeAdminRedirect />} />
      </Route>
    </>
  );
}
