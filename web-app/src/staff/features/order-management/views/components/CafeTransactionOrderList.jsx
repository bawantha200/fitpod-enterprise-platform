import { ORDER_STATUS_LABELS } from '../../../../../shared/models/cafe/cafeOrder';
import { formatCurrency, formatDateTime } from '../../../../../shared/utils/cafeFormatters';
import { cafeTheme } from '../../../../../shared/constants/cafeTheme';

export default function CafeTransactionOrderList({ available, loading, error, orders, visibleOrders, onRetry, onViewDetails }) {
  if (!available) return <p role="status" className={`${cafeTheme.muted} mt-5`}>Order transaction access requires the existing Café order read permission.</p>;
  if (loading) return <p role="status" className={`${cafeTheme.muted} mt-5`}>Loading Café orders...</p>;
  if (error && orders.length === 0) return <div className="mt-5"><p role="alert" className="text-sm text-[#ff6b6b]">{error}</p><button type="button" className={`${cafeTheme.buttonPrimary} mt-3`} onClick={onRetry}>Try again</button></div>;

  return <>
    {error && <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm"><p role="alert">Some order records could not be loaded: {error}</p><button type="button" className="mt-2 underline" onClick={onRetry}>Retry</button></div>}
    {visibleOrders.length === 0 ? <p className={`${cafeTheme.muted} mt-5`}>{orders.length ? 'No orders match these filters.' : 'No Café orders are available.'}</p> :
      <div className="mt-5 overflow-x-auto rounded-xl border border-[#303030]">
        <table className="w-full min-w-[58rem] text-left text-sm">
          <caption className="sr-only">Café order transaction records</caption>
          <thead className="border-b border-[#303030] text-xs uppercase text-[#a0a0a0]"><tr>
            <th scope="col" className="px-4 py-3">Order</th><th scope="col" className="px-4 py-3">Customer</th><th scope="col" className="px-4 py-3">Placed</th><th scope="col" className="px-4 py-3">Items</th><th scope="col" className="px-4 py-3">Order total</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Selected method</th><th scope="col" className="px-4 py-3"><span className="sr-only">Details</span></th>
          </tr></thead>
          <tbody>{visibleOrders.map((order) => <tr key={order.id} className="border-b border-[#303030] last:border-0">
            <th scope="row" className="px-4 py-3 font-semibold">#{order.orderNumber}</th>
            <td className="px-4 py-3">{order.customerName}</td>
            <td className="whitespace-nowrap px-4 py-3 text-[#a0a0a0]">{formatDateTime(order.createdAt)}</td>
            <td className="max-w-64 truncate px-4 py-3 text-[#a0a0a0]" title={order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ')}</td>
            <td className="whitespace-nowrap px-4 py-3">{formatCurrency(order.total)}</td>
            <td className="px-4 py-3">{ORDER_STATUS_LABELS[order.status] || order.status}</td>
            <td className="px-4 py-3 text-[#a0a0a0]">{order.paymentMethod || 'Not selected'} <span className="block text-xs">context only</span></td>
            <td className="px-4 py-3"><button type="button" className={cafeTheme.buttonGhost} onClick={() => onViewDetails(order)} aria-label={`View order receipt ${order.orderNumber}`}>Details</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
  </>;
}
