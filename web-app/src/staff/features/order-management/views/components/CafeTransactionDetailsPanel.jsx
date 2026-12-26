import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import OrderStatusBadge from '../../../../../shared/components/cafe/OrderStatusBadge';
import { cafeTheme } from '../../../../../shared/constants/cafeTheme';
import { ORDER_SOURCE_LABELS } from '../../../../../shared/models/cafe/cafeOrder';
import { formatCurrency, formatDateTime } from '../../../../../shared/utils/cafeFormatters';
import { calculateOrderItemsSubtotal } from '../../models/cafeTransactions';
import { printCafeOrderReceipt } from '../../utils/printCafeOrderReceipt.js';

export default function CafeTransactionDetailsPanel({ order, isLoading, error, onClose, onRetry }) {
  const closeButton = useRef(null);

  useEffect(() => {
    closeButton.current?.focus();
    const handleKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end print:static print:block">
      <style>{`@media print { body * { visibility: hidden !important; } #cafe-order-receipt, #cafe-order-receipt * { visibility: visible !important; } #cafe-order-receipt { position: absolute; inset: 0; width: 100%; height: auto; max-width: none; overflow: visible; border: 0; background: #fff; color: #111; } }`}</style>
      <button type="button" aria-label="Close order details" className="absolute inset-0 bg-black/70 print:hidden" onClick={onClose} />
      <aside role="dialog" aria-modal="true" aria-labelledby="cafe-transaction-details-title"
        id="cafe-order-receipt"
        className="relative h-full w-full max-w-lg overflow-y-auto border-l border-[#303030] bg-[#0a0a0a] p-5 sm:p-6 print:static print:h-auto print:w-full print:max-w-none print:overflow-visible print:border-0 print:bg-white print:p-0 print:text-black">
        <div className="flex items-start justify-between gap-3 print:hidden">
          <div>
            <h2 id="cafe-transaction-details-title" className="text-xl font-bold">{order ? `Order #${order.orderNumber}` : 'Order details'}</h2>
            {order && <p className={cafeTheme.muted}>{ORDER_SOURCE_LABELS[order.source]} for {order.customerName}</p>}
          </div>
          <button ref={closeButton} type="button" onClick={onClose} aria-label="Close order details" className="rounded-lg border border-[#303030] p-2 hover:border-[#b6ff00]"><X size={18} /></button>
        </div>

        {isLoading && <p role="status" className={`${cafeTheme.muted} mt-6 print:hidden`}>Loading order details...</p>}
        {!isLoading && error && <div className="mt-6 print:hidden"><p role="alert" className="text-sm text-[#ff6b6b]">{error}</p><button type="button" className={`${cafeTheme.buttonPrimary} mt-3`} onClick={onRetry}>Try again</button></div>}
        {!isLoading && !error && order && <>
          <header className="mt-3 flex items-start justify-between gap-4 print:mt-0">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#b6ff00] print:text-black">FitPod Café · Order receipt</p>
              <h2 className="mt-2 text-xl font-bold print:text-black">Order #{order.orderNumber}</h2>
              <p className={`${cafeTheme.muted} mt-1 print:text-gray-600`}>{formatDateTime(order.createdAt)}</p>
              <p className={`${cafeTheme.muted} mt-1 print:text-gray-600`}>{ORDER_SOURCE_LABELS[order.source]} · {order.customerName}</p>
            </div>
            <OrderStatusBadge status={order.status} />
          </header>

          <div className="mt-5 rounded-xl border border-[#303030] p-4 print:border-gray-300">
            <h3 className="font-semibold">Items</h3>
            <ul className="mt-3 divide-y divide-[#303030] print:divide-gray-200">
              {order.items.map((item, index) => <li key={`${item.menuItemId}-${index}`} className="flex justify-between gap-4 py-2 text-sm">
                <span>{item.quantity} × {item.name}</span><span>{formatCurrency(Number(item.unitPrice) * Number(item.quantity))}</span>
              </li>)}
            </ul>
            <dl className="mt-3 space-y-2 border-t border-[#303030] pt-3 text-sm print:border-gray-300">
              <div className="flex justify-between gap-4"><dt>Items subtotal</dt><dd>{formatCurrency(calculateOrderItemsSubtotal(order))}</dd></div>
              <div className="flex justify-between gap-4 font-bold"><dt>Order total (backend)</dt><dd>{formatCurrency(order.total)}</dd></div>
            </dl>
          </div>

          <div className="mt-4 rounded-xl border border-[#303030] p-4 text-sm print:border-gray-300">
            <p><span className="font-semibold">Order status:</span> {order.status}</p>
            <p className="mt-2"><span className="font-semibold">Selected payment method:</span> {order.paymentMethod || 'Not selected'}</p>
            <p className="mt-2 text-xs text-[#a0a0a0] print:text-gray-600">Selected method is order context only and does not confirm payment. This is an order receipt, not a payment receipt.</p>
            {order.customerPhone && <p className="mt-2"><span className="font-semibold">Customer phone:</span> {order.customerPhone}</p>}
            {order.notes && <p className="mt-2"><span className="font-semibold">Order note:</span> {order.notes}</p>}
          </div>

          <div className="mt-5 print:hidden">
            <button type="button" className={cafeTheme.buttonPrimary} onClick={() => printCafeOrderReceipt()}>Print order receipt</button>
            <p className={`${cafeTheme.muted} mt-2 text-xs`}>Payment receipt and transaction details are unavailable until the Payment team provides an authorized Café transaction contract.</p>
          </div>
        </>}
      </aside>
    </div>
  );
}
