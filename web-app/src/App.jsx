import { BrowserRouter, Routes, Route, Navigate} from 'react-router-dom';


import HomePage from './customer/views/pages/HomePage';
import AboutUsPage from './customer/views/pages/AboutUsPage';
import ServicesPage from './customer/views/pages/ServicesPage';
import OurPodPage from './customer/views/pages/OurPodPage';
import ContactUsPage from './customer/views/pages/ContactUsPage';
import FAQPage from './customer/views/pages/FAQPage';
import CafePage from './customer/views/pages/CafePage';
import CafeRoutes from './cafe/CafeRoutes';
import CafeCustomerRoutes from './cafe/customer/CafeCustomerRoutes';
import CafeLayout from './cafe/common/views/components/CafeLayout';
import CafeAdminSessionBridge from './cafe/admin/views/components/CafeAdminSessionBridge';
import AdminMenuPage from './cafe/admin/views/pages/AdminMenuPage';
import AdminCategoriesPage from './cafe/admin/views/pages/AdminCategoriesPage';
import AdminOrdersPage from './cafe/admin/views/pages/AdminOrdersPage';
import AdminReportsPage from './cafe/admin/views/pages/AdminReportsPage';
import AdminLayout from './admin/views/components/AdminLayout';
import { AdminLoginEntry, RequireAdminSession } from './admin/views/components/AdminSessionBoundary';
import AdminLoginPage from './admin/views/pages/AdminLoginPage';
import AdminSessionProvider from './admin/viewmodels/AdminSessionProvider';
import DashboardPage from './admin/views/pages/DashboardPage';
import ComingSoonPage from './admin/views/pages/ComingSoonPage';
import PodManagementPage from './admin/views/pages/PodManagementPage';
import BookingManagementPage from './admin/views/pages/BookingManagementPage';
import WalletPage from './customer/views/pages/WalletPage';
import LoginPage from './customer/views/pages/LoginPage';
import CustomerLayout from './customer/views/components/CustomerLayout';
import { getCafeInventoryRoutes } from './cafe-inventory';
import UserManagementPage from './admin/views/pages/UserManagementPage';
import PromotionManagementPage from './admin/views/pages/PromotionManagementPage';
import AuditLogsPage from './admin/views/pages/AuditLogsPage';
import PageSettingsPage from './admin/views/pages/PageSettingsPage';
import BookingPricesPage from './admin/views/pages/BookingPricesPage';
import { CustomerWebsiteContentBoundary } from './customer/viewmodels/WebsiteContentProvider';


function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<CustomerLayout />}>
        <Route element={<CustomerWebsiteContentBoundary />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/about" element={<AboutUsPage />} />
          <Route path="/services" element={<ServicesPage />} />
          <Route path="/our-pod" element={<OurPodPage />} />
          <Route path="/contact" element={<ContactUsPage />} />
          <Route path="/faq" element={<FAQPage />} />
          <Route path="/cafe" element={<CafePage />} />
          <Route path="/cafe-portal/*" element={<CafeRoutes />} />
          <Route path="/cafe-order/*" element={<CafeCustomerRoutes />} />
          <Route path="/wallet" element={<WalletPage />} />
        </Route>
        <Route path="/login" element={<LoginPage />} />

        </Route>

        <Route element={<AdminSessionProvider />}>
          <Route path="/admin">
            <Route element={<AdminLoginEntry />}>
              <Route path="login" element={<AdminLoginPage />} />
            </Route>
            <Route element={<RequireAdminSession />}>
              <Route element={<AdminLayout />}>
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<DashboardPage />} />
                <Route path="pods" element={<PodManagementPage />} />
                <Route path="pricing" element={<BookingPricesPage />} />
                <Route path="bookings" element={<BookingManagementPage />} />
                <Route path="users" element={<UserManagementPage />} />
                <Route path="promotions" element={<PromotionManagementPage />} />
                <Route path="page-settings" element={<PageSettingsPage />} />
                <Route path="audit-logs" element={<AuditLogsPage />} />
                <Route path="*" element={<ComingSoonPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="/cafe-portal/admin" element={<RequireAdminSession />}>
            <Route element={<CafeAdminSessionBridge />}>
              <Route element={<CafeLayout />}>
                <Route index element={<Navigate to="menu" replace />} />
                <Route path="menu" element={<AdminMenuPage />} />
                <Route path="categories" element={<AdminCategoriesPage />} />
                <Route path="orders" element={<AdminOrdersPage />} />
                <Route path="reports" element={<AdminReportsPage />} />
                <Route path="*" element={<Navigate to="/cafe-portal/admin/menu" replace />} />
              </Route>
            </Route>
          </Route>
        </Route>
        <Route path="/wallet" element={<WalletPage />} />

        {getCafeInventoryRoutes()}
      </Routes>
    
    </BrowserRouter>
  );
}

export default App;
