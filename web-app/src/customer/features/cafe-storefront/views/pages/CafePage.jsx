import { Navigate } from 'react-router-dom';
import auth from '../../../../../shared/services/auth/authService';
import CafePresentation from '../components/CafePresentation';
import Header from '../../../../layout/Header';
import Footer from '../../../../layout/Footer';

export default function CafePage() {
  let customer;
  try { customer = auth.getCurrentUser(); } catch { customer = undefined; }
  let hasCustomerSession;
  try { hasCustomerSession = Boolean(auth.getToken()); } catch { hasCustomerSession = false; }
  if (hasCustomerSession && customer?.userType === 'CUSTOMER') return <Navigate to="/cafe-order" replace />;
  return <><Header /><CafePresentation /><Footer /></>;
}
