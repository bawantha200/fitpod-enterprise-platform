import Dashboard from './features/group-booking/views/Dashboard';
import Invitations from './features/group-booking/views/Invitations';
import BookingConfirmation from './features/bookings/views/BookingConfirmation';
import BookingPayment from './features/payment/views/BookingPayment';
import PaymentReceipt from './features/payment/views/PaymentReceipt';
import PaymentHistory from './features/payment/views/PaymentHistory';
import NewBooking from './features/new-booking/views/NewBooking';
import { Route } from 'react-router-dom';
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
import PasswordRecovery from './auth/PasswordRecovery';
import RegistrationPage from './auth/RegistrationPage';
import WebsiteLayout from './layout/WebsiteLayout';
import BookingsPage from './features/bookings/views/BookingsPage';
import CustomerHome from './features/home/views/pages/CustomerHome';
import CustomerLayout from '../customer/layout/CustomerLayout';
import { CustomerWebsiteContentBoundary } from '../customer/features/website/viewmodels/WebsiteContentProvider';
import LegacyCustomerLogin from './auth/LegacyCustomerLogin';
import ProfilePage from './features/profile/ProfilePage';
import Friends from './features/profile/Friends';
import BookingIntentBoundary from './layout/BookingIntentBoundary';

export function getCustomerRoutes() {
  return (
    <>
      <Route element={<WebsiteLayout />}>
        <Route element={<CustomerWebsiteContentBoundary />}>
          <Route element={<BookingIntentBoundary />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/about" element={<AboutUsPage />} />
            <Route path="/services" element={<ServicesPage />} />
            <Route path="/our-pod" element={<OurPodPage />} />
            <Route path="/contact" element={<ContactUsPage />} />
            <Route path="/faq" element={<FAQPage />} />
            <Route path="/cafe" element={<CafePage />} />
          </Route>
        </Route>
        <Route path="/customer/login" element={<LegacyCustomerLogin />} />
      </Route>
      <Route path="/forgot-password" element={<PasswordRecovery key="request" />} />
      <Route path="/reset-password" element={<PasswordRecovery key="reset" reset />} />
      <Route element={<CustomerWebsiteContentBoundary />}>
        <Route element={<BookingIntentBoundary />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegistrationPage />} />
        </Route>
      </Route>
      <Route element={<CustomerLayout />}>
        <Route path="/cafe-order/*" element={<CafeCustomerRoutes />} />
      </Route>
      <Route element={<CustomerLayout />}>
        <Route path="/customer/booking/new" element={<NewBooking />} />
        <Route path="/customer/home" element={<CustomerHome />} />
        <Route path="/customer/invitations" element={<Invitations />} />
        <Route path="/customer/invitations/:invitationId" element={<Dashboard />} />
        <Route path="/customer/bookings/:bookingId/group" element={<Dashboard />} />
        <Route path="/customer/bookings/:bookingId/payment" element={<BookingPayment />} />
        <Route path="/customer/bookings/:bookingId/receipt" element={<PaymentReceipt />} />
        <Route path="/customer/bookings/:bookingId/success" element={<BookingConfirmation />} />
        <Route path="/customer/bookings/:bookingId?" element={<BookingsPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/friends" element={<Friends />} />
        <Route path="/wallet/history" element={<PaymentHistory />} />
      </Route>
    </>
  );
}
