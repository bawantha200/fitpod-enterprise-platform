import CafeCancellation from './CafeCancellation';
/**
 * CafeMyOrdersPage.jsx  (View)
 * ------------------------------------------------------------------
 * "My orders": the customer's cafe orders, with the ones still being
 * prepared at the top and past orders below. Clicking an order opens
 * its tracking page. It refreshes by itself while any order is still in
 * progress. Covers View Order History and View Order Details.
 * All logic is in useCafeOrdersViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import { Link, useNavigate } from 'react-router-dom';
import OrderListCard from '../components/OrderListCard';
import CafeCheckoutRecovery from '../components/CafeCheckoutRecovery';
import useCafeOrdersViewModel from '../../viewmodels/useCafeOrdersViewModel';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';

export default function CafeMyOrdersPage() {
  const navigate = useNavigate();
  const vm = useCafeOrdersViewModel();
  const openOrder = (order) => navigate(CAFE_ORDER_PATHS.order(order.id));

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-extrabold tracking-tight">My orders</h1>
      <CafeCheckoutRecovery orders canDiscard={!vm.isLoading && !vm.loadError} />
      <Link className="my-3 block font-bold text-[#B6FF00]" to="/wallet?activity=cafe">Cafe payment history</Link>
      <p className="mb-6 mt-2 text-sm text-[#a0a0a0]">Your FitPod Cafe orders, newest first.</p>

      {vm.isLoading ? (
        <p className="text-sm text-[#a0a0a0]">Loading your orders...</p>
      ) : vm.loadError ? (
        <div className="max-w-md rounded-2xl border border-[#303030] bg-[#171717] p-6">
          <p role="alert" className="text-sm text-[#ff6b6b]">
            {vm.loadError}
          </p>
          <button type="button" onClick={vm.reload} className="mt-4 rounded-lg bg-[#b6ff00] px-4 py-2 text-sm font-semibold text-black">
            Try again
          </button>
        </div>
      ) : !vm.hasOrders ? (
        <div className="py-12 text-center">
          <p className="text-5xl" aria-hidden="true">
            🧾
          </p>
          <h2 className="mt-3 text-lg font-bold">No orders yet</h2>
          <p className="mt-1 text-sm text-[#a0a0a0]">When you order from the cafe, it will show up here.</p>
          <Link to={CAFE_ORDER_PATHS.menu} className="mt-6 inline-flex h-12 items-center rounded-xl bg-[#b6ff00] px-6 text-sm font-bold text-black">
            Browse the menu
          </Link>
        </div>
      ) : (
        <>
          {vm.active.length > 0 && (
            <div className="mb-6">
              <h2 className="mb-3 text-base font-bold">In progress</h2>
              {vm.active.map((order) => (
                <div key={order.id}>
                  <OrderListCard order={order} onOpen={openOrder} />
                  <CafeCancellation order={order} reload={vm.reload} />
                </div>
              ))}
            </div>
          )}
          {vm.past.length > 0 && (
            <div>
              <h2 className="mb-3 text-base font-bold">Past orders</h2>
              {vm.past.map((order) => (
                <div key={order.id}>
                  <OrderListCard order={order} onOpen={openOrder} />
                  <CafeCancellation order={order} reload={vm.reload} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
