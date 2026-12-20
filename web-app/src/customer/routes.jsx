import { Navigate, Route, useLocation } from 'react-router-dom';
import HomePage from '../customer/features/website/views/pages/HomePage';
import AboutUsPage from '../customer/features/website/views/pages/AboutUsPage';
import ServicesPage from '../customer/features/website/views/pages/ServicesPage';
import OurPodPage from '../customer/features/website/views/pages/OurPodPage';
import ContactUsPage from '../customer/features/website/views/pages/ContactUsPage';
import FAQPage from '../customer/features/website/views/pages/FAQPage';
import CafePage from '../customer/features/cafe-storefront/views/pages/CafePage';
import CafeCustomerRoutes from '../customer/features/cafe-storefront/routes';
import WalletPage from '../customer/features/wallet/views/pages/WalletPage';
import LoginPage from '../customer/auth/LoginPage';
import CustomerLayout from '../customer/layout/CustomerLayout';
import { CustomerWebsiteContentBoundary } from '../customer/features/website/viewmodels/WebsiteContentProvider';

function LegacyCustomerLogin() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/login', search, hash }} replace />;
}

export function getCustomerRoutes() {
  return (
    <Route element={<CustomerLayout />}>
    <Route element={<CustomerWebsiteContentBoundary />}>
      <Route path="/" element={<HomePage />} />
      <Route path="/about" element={<AboutUsPage />} />
      <Route path="/services" element={<ServicesPage />} />
      <Route path="/our-pod" element={<OurPodPage />} />
      <Route path="/contact" element={<ContactUsPage />} />
      <Route path="/faq" element={<FAQPage />} />
      <Route path="/cafe" element={<CafePage />} />
      <Route path="/cafe-order/*" element={<CafeCustomerRoutes />} />
      <Route path="/wallet" element={<WalletPage />} />
    </Route>
    <Route path="/customer/login" element={<LegacyCustomerLogin />} />
    <Route path="/login" element={<LoginPage />} />

    </Route>
  );
}
