/**
 * CafeCustomerRoutes.jsx
 * ------------------------------------------------------------------
 * ENTRY POINT of the customer cafe on the website. App.jsx mounts this
 * ONE component at  /cafe-order/*  - everything else about its routing
 * lives here, inside our own folder.
 *
 *   /cafe-order                  menu
 *   /cafe-order/cart             cart and checkout choices
 *   /cafe-order/pay              review and pay
 *   /cafe-order/success/:id      order placed
 *   /cafe-order/orders           my orders
 *   /cafe-order/orders/:id       track one order
 * ------------------------------------------------------------------
 */
import { Navigate, Route, Routes } from 'react-router-dom';
import CafeCartPage from './views/pages/CafeCartPage';
import CafeMenuPage from './views/pages/CafeMenuPage';
import CafeMyOrdersPage from './views/pages/CafeMyOrdersPage';
import CafeOrderSuccessPage from './views/pages/CafeOrderSuccessPage';
import CafeOrderTrackingPage from './views/pages/CafeOrderTrackingPage';
import CafeReviewPaymentPage from './views/pages/CafeReviewPaymentPage';
import { CAFE_ORDER_PATHS } from './constants/cafeCustomerConfig';
import auth from '../../../shared/services/auth/authService';
import { cafeCartStore } from './store/cafeCartStore';
import { useEffect } from 'react';

export default function CafeCustomerRoutes() {
  useEffect(() => {
    if (typeof sessionStorage === 'undefined') return;
    const customerId = auth.getCurrentUser()?.id || '';
    const ownerKey = 'fitpod.cafe.cart.owner';
    if (sessionStorage.getItem(ownerKey) !== customerId) cafeCartStore.clear();
    if (customerId) sessionStorage.setItem(ownerKey, customerId);
  }, []);
  return (
    <Routes>
      <Route index element={<CafeMenuPage />} />
      <Route path="cart" element={<CafeCartPage />} />
      <Route path="pay" element={<CafeReviewPaymentPage />} />
      <Route path="success/:orderId" element={<CafeOrderSuccessPage />} />
      <Route path="orders" element={<CafeMyOrdersPage />} />
      <Route path="orders/:orderId" element={<CafeOrderTrackingPage />} />
      <Route path="*" element={<Navigate to={CAFE_ORDER_PATHS.menu} replace />} />
    </Routes>
  );
}
