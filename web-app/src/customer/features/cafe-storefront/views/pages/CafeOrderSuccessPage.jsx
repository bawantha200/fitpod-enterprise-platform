import { paymentLabel } from '../../../../../shared/models/paymentStatus.js';
import { PAYMENT_METHOD_LABELS } from '../../../../../shared/models/cafe/cafeOrder.js';
/**
 * CafeOrderSuccessPage.jsx  (View)
 * ------------------------------------------------------------------
 * Shown after verified payment: a tick, a
 * receipt, and two buttons - track the order, or go back to the menu.
 * Styled like the mobile app's success screen.
 * ------------------------------------------------------------------
 */
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import useCafeOrderLoader from '../../viewmodels/useCafeOrderLoader';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { formatOrderCode, ORDER_STATUS_PILLS } from '../../models/customerOrder';
import { formatPickup } from '../../../../../shared/utils/cafeTime.js';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters.js';
import CafeOrderPromotionSummary from '../../../../../shared/components/cafe/CafeOrderPromotionSummary.jsx';

function ReceiptRow({ label, value, valueClass = '' }) {
  return (
    <div className="mb-4 flex items-center justify-between text-sm">
      <dt className="text-[#a0a0a0]">{label}</dt>
      <dd className={`ml-4 flex-1 text-right font-semibold ${valueClass}`}>{value}</dd>
    </div>
  );
}

export default function CafeOrderSuccessPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { order, isLoading, loadError, reload } = useCafeOrderLoader(orderId);

  if (isLoading) return <p className="text-sm text-[#a0a0a0]">Loading your order...</p>;

  if (order && (order.status === 'cancelled' || order.paymentStatus !== 'PAID' || !order.paymentReference || !order.paidAt)) {
    return <Link to={CAFE_ORDER_PATHS.order(order.id)}>View current payment status</Link>;
  }
  if (!order) {
    return (
      <section className="mx-auto max-w-md">
        <p role="alert" className="text-sm text-[#ff6b6b]">
          {loadError || 'This order could not be found.'}
        </p>
        {loadError && <button type="button" onClick={reload} className="mt-3 rounded-lg border border-[#303030] px-4 py-2 text-sm">Try again</button>}
        <Link to={CAFE_ORDER_PATHS.menu} className="mt-4 inline-flex h-12 items-center rounded-xl bg-[#b6ff00] px-6 text-sm font-bold text-black">
          Back to menu
        </Link>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-md flex-col items-center py-6 text-center">
      <div className="mb-7 flex h-[92px] w-[92px] items-center justify-center rounded-full bg-[#b6ff00]/15">
        <div className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[#b6ff00]">
          <Check size={34} strokeWidth={3} className="text-black" aria-hidden="true" />
        </div>
      </div>

      <h1 className="text-[28px] font-extrabold">Order received</h1>
      <p className="mt-3 text-sm text-[#a0a0a0]">
        Your order is with the FitPod Cafe now.
      </p>

      <div className="mt-9 w-full rounded-[24px] border border-[#292929] bg-[#111111] p-6">
        <p className="text-xs font-extrabold tracking-[2px] text-[#a0a0a0]">PAYMENT RECEIPT</p>
        <p className="mt-4 text-[36px] font-extrabold text-[#b6ff00]">{formatCurrency(order.total)}</p>
        <div className="my-6 h-px bg-[#292929]" />
        <dl>
          <ReceiptRow label="Order" value={formatOrderCode(order)} />
          {order.items.map(item => <ReceiptRow key={item.menuItemId} label={item.quantity + ' x ' + item.name} value={formatCurrency(item.unitPrice) + ' each'} />)}
          <ReceiptRow label="Subtotal" value={Number.isFinite(order.subtotal) ? formatCurrency(order.subtotal) : 'Unavailable'} />
          <ReceiptRow label="Payment status" value={paymentLabel(order.paymentStatus)} />
          {Number.isFinite(order.discount) && <ReceiptRow label="Discount" value={formatCurrency(order.discount)} />}
          <ReceiptRow label="Payment method" value={PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Not selected'} />
          <ReceiptRow label="Reference" value={order.paymentReference} valueClass="break-all" />
          <ReceiptRow label="Paid" value={new Date(order.paidAt).toLocaleString('en-GB', {timeZone:'Asia/Colombo'})} />
          <ReceiptRow label="Order status" value={ORDER_STATUS_PILLS[order.status]?.label || order.status} valueClass="text-[#b6ff00]" />
          {order.pickupAt && <ReceiptRow label="Pickup" value={formatPickup(order.pickupAt)} />}
        </dl>
        <CafeOrderPromotionSummary order={order} />
      </div>

      <div className="mt-8 w-full">
        <button type="button" onClick={() => navigate(CAFE_ORDER_PATHS.order(order.id))} className="w-full rounded-2xl bg-[#b6ff00] py-4 text-base font-extrabold text-black transition hover:bg-[#c8ff3d]">
          Track order
        </button>
        <button type="button" onClick={() => navigate(CAFE_ORDER_PATHS.menu)} className="mt-3 w-full rounded-2xl border border-[#303030] py-4 text-base font-bold transition hover:border-[#b6ff00]">
          Back to menu
        </button>
      </div>
    </section>
  );
}
