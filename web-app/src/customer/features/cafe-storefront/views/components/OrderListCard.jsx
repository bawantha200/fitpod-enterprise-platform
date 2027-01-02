import { paymentLabel } from '../../../../../shared/models/paymentStatus.js';
import { PAYMENT_METHOD_LABELS } from '../../../../../shared/models/cafe/cafeOrder.js';
/**
 * OrderListCard.jsx  (View component)
 * One order in the "My orders" list: number, status pill, what was
 * ordered, pickup time and total. Clicking it opens the tracking page.
 */
import { ORDER_STATUS_PILLS, formatOrderCode } from '../../models/customerOrder';
import { formatPickup } from '../../../../../shared/utils/cafeTime.js';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters.js';

export default function OrderListCard({ order, onOpen }) {
  const pill = ORDER_STATUS_PILLS[order.status];
  const itemsText = order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ');

  return (
    <button
      type="button"
      onClick={() => onOpen(order)}
      aria-label={`Order ${formatOrderCode(order)}, ${pill.label}, ${formatCurrency(order.total)}. Open`}
      className="mb-3 block w-full rounded-2xl border border-[#303030] bg-[#171717] p-4 text-left transition hover:border-[#b6ff00] focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">{formatOrderCode(order)}</span>
        <span className="rounded-full border px-3 py-1 text-[10px] font-extrabold" style={{ borderColor: pill.color, color: pill.color }}>
          {pill.label.toUpperCase()}
        </span>
      </div>
      <p className="mt-3 line-clamp-2 text-xs text-[#a0a0a0]">{itemsText}</p>
      {order.paymentStatus && <p className="text-xs mt-2">{PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Payment'} · {paymentLabel(order.paymentStatus)}</p>}
      <div className="mt-3 flex items-center justify-between">
        <span className="text-[11px] text-[#777777]">Pickup · {formatPickup(order.pickupAt)}</span>
        <span className="text-sm font-bold text-[#b6ff00]">{formatCurrency(order.total)}</span>
      </div>
    </button>
  );
}
