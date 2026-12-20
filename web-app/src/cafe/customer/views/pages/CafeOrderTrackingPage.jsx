/**
 * CafeOrderTrackingPage.jsx  (View)
 * ------------------------------------------------------------------
 * "Order status" (Figma: "Cafe order tracking"): the order number, a
 * friendly headline, the Received / Preparing / Ready tracker, the
 * pickup time and the list of what was ordered. It refreshes by itself
 * while the cafe is working on the order: when the staff accept,
 * prepare or finish it in the staff portal, the tracker moves. A
 * customer can cancel an order until the cafe accepts it.
 * Covers Track Order Status, View Order Details and Cancel Order.
 * ------------------------------------------------------------------
 */
import { useParams } from 'react-router-dom';
import { Clock } from 'lucide-react';
import BackLink from '../components/BackLink';
import ItemImage from '../components/ItemImage';
import OrderStatusTracker from '../components/OrderStatusTracker';
import useCafeOrderTrackingViewModel from '../../viewmodels/useCafeOrderTrackingViewModel';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { formatOrderCode, getPaymentBadge, getPickupCard, getStatusCopy, getTotalLabel, getTrackerSteps } from '../../models/customerOrder';
import { ORDER_STATUS } from '../../../common/models/cafeOrder';
import { formatCurrency } from '../../../common/utils/formatters';

export default function CafeOrderTrackingPage() {
  const { orderId } = useParams();
  const vm = useCafeOrderTrackingViewModel(orderId);
  const { order } = vm;

  return (
    <section className="mx-auto max-w-2xl">
      <BackLink to={CAFE_ORDER_PATHS.orders}>My orders</BackLink>

      {vm.isLoading && <p className="text-sm text-[#a0a0a0]">Loading your order...</p>}

      {!vm.isLoading && !order && (
        <div><p role="alert" className="text-sm text-[#ff6b6b]">{vm.loadError || 'This order could not be found.'}</p>
          {vm.loadError && <button type="button" className="mt-3 rounded-lg border border-[#303030] px-4 py-2 text-sm" onClick={vm.reload}>Try again</button>}
        </div>
      )}

      {order && (() => {
        const copy = getStatusCopy(order);
        const steps = getTrackerSteps(order);
        const badge = getPaymentBadge(order, formatCurrency);
        const pickup = getPickupCard(order);
        const photoItems = order.items.slice(0, 2);
        const showPickup = ![ORDER_STATUS.REJECTED, ORDER_STATUS.CANCELLED, ORDER_STATUS.COMPLETED].includes(order.status);

        return (
          <>
            <p className="text-[10px] font-extrabold tracking-wider text-[#b6ff00]">ORDER {formatOrderCode(order)}</p>
            <h1 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">{copy.headline}</h1>
            <p className="mb-5 mt-2 text-sm text-[#a0a0a0]">{copy.subtitle}</p>

            <div className="mb-5 grid grid-cols-2 gap-3">
              {photoItems.map((item) => (
                <div key={item.menuItemId} className={`overflow-hidden rounded-2xl ${photoItems.length === 1 ? 'col-span-2' : ''}`}>
                  <ItemImage item={item} className="h-36" emojiClass="text-5xl" />
                </div>
              ))}
            </div>

            {/* Status */}
            <div className="rounded-2xl border border-[#303030] bg-[#171717] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">{copy.title}</h2>
                {badge && <span className="rounded-full border border-[#b6ff00] px-3 py-1 text-[10px] font-extrabold text-[#b6ff00]">{badge}</span>}
              </div>
              {steps ? (
                <OrderStatusTracker steps={steps} />
              ) : (
                <p className="mt-3 text-sm text-[#a0a0a0]">
                  {order.status === ORDER_STATUS.REJECTED
                    ? 'The cafe could not accept this order. Contact support with your order reference if you have a payment question.'
                    : 'This order was cancelled. Contact support with your order reference if you have a payment question.'}
                </p>
              )}
            </div>

            {/* Pickup */}
            {showPickup && (
              <div className="mt-4 flex gap-3 rounded-2xl border border-[#b6ff00] p-4">
                <Clock size={22} strokeWidth={2} aria-hidden="true" className="shrink-0 text-[#b6ff00]" />
                <div>
                  <p className="text-sm font-bold text-[#b6ff00]">{pickup.title}</p>
                  <p className="mt-1 text-xs leading-5 text-[#a0a0a0]">{pickup.detail}</p>
                </div>
              </div>
            )}

            {/* What was ordered */}
            <div className="mt-4 rounded-2xl border border-[#303030] bg-[#171717] p-5">
              <h2 className="mb-3 text-lg font-bold">Your order</h2>
              <ul>
                {order.items.map((item) => (
                  <li key={item.menuItemId} className="flex items-center justify-between py-1.5">
                    <span className="mr-3 flex-1 text-[13px] text-[#a0a0a0]">
                      {item.quantity} × {item.name} · {formatCurrency(item.unitPrice)}
                    </span>
                    <span className="text-sm font-bold">{formatCurrency(item.unitPrice * item.quantity)}</span>
                  </li>
                ))}
              </ul>
              {order.notes && <p className="mt-2 text-xs text-[#a0a0a0]">Your note: {order.notes}</p>}
              <div className="mt-3 flex items-center justify-between border-t border-[#303030] pt-3">
                <span className="text-sm text-[#a0a0a0]">{getTotalLabel(order)}</span>
                <span className="text-base font-bold text-[#b6ff00]">{formatCurrency(order.total)}</span>
              </div>
            </div>

          </>
        );
      })()}

    </section>
  );
}
