import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { useStaffSession } from '../../../../auth/staffSessionContext';
import { cafeTheme } from '../../../../../shared/constants/cafeTheme';
import cafeStaffOrderApi from '../../services/cafeStaffOrderApi.js';
import { loadCafeOrderDetails, loadCafeOrderTransactions } from '../../services/cafeTransactionsWorkflow.js';
import CafeTransactionDetailsPanel from '../components/CafeTransactionDetailsPanel.jsx';
import CafeTransactionOrderList from '../components/CafeTransactionOrderList.jsx';
import {
  filterCafeOrders,
  getCafeTransactionListState,
  TRANSACTION_ORDER_TYPES,
  TRANSACTION_STATUS_FILTERS,
} from '../../models/cafeTransactions.js';

export default function StaffCafeTransactionsPage() {
  const { session, restore } = useStaffSession();
  const available = Boolean(session?.permissions.includes('cafe.orders.read'));
  const [revision, setRevision] = useState(0);
  const [orderResult, setOrderResult] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [orderType, setOrderType] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [detailsRevision, setDetailsRevision] = useState(0);
  const [detailsResult, setDetailsResult] = useState(null);
  const listState = getCafeTransactionListState({ available, result: orderResult, revision });
  const orders = listState.orders;
  const loading = listState.loading;
  const loadError = listState.error;
  const detailsKey = selectedId ? `${selectedId}:${detailsRevision}` : '';
  const currentDetails = detailsResult?.key === detailsKey ? detailsResult : null;
  const selectedOrder = currentDetails?.order ?? null;
  const detailsLoading = Boolean(selectedId && !currentDetails);
  const detailsError = currentDetails?.error ?? '';

  useEffect(() => {
    if (!available) return undefined;
    const controller = new AbortController();
    loadCafeOrderTransactions(cafeStaffOrderApi, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setOrderResult({ revision, ...result });
      if (result.authRequired) void restore();
    });
    return () => controller.abort();
  }, [available, revision, restore]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    loadCafeOrderDetails(cafeStaffOrderApi, selectedId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setDetailsResult({ key: detailsKey, ...result });
        if (result.authRequired) void restore();
      });
    return () => controller.abort();
  }, [detailsKey, detailsRevision, restore, selectedId]);

  const visibleOrders = useMemo(() => filterCafeOrders(orders, { search, status, orderType }), [orders, orderType, search, status]);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const closeDetails = useCallback(() => { setSelectedId(null); }, []);

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#b6ff00]">Café operations</p>
          <h1 className={`${cafeTheme.title} mt-1`}>Transactions</h1>
          <p className={`${cafeTheme.muted} mt-1`}>Café orders and their current operational status.</p>
        </div>
        <button type="button" className={cafeTheme.buttonGhost} onClick={refresh} disabled={!available || loading}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh orders
        </button>
      </header>

      <section className={`${cafeTheme.card} p-4 sm:p-5`} aria-labelledby="cafe-order-transactions-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 id="cafe-order-transactions-heading" className="text-lg font-bold">Order transactions</h2><p className={`${cafeTheme.muted} mt-1 text-sm`}>Backend order records, not proof of payment.</p></div>
          <span className="text-sm text-[#a0a0a0]">{visibleOrders.length} shown · {orders.length} loaded</span>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(14rem,1.5fr)_1fr_1fr]">
          <label className="relative">
            <span className="sr-only">Search orders</span><Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#a0a0a0]" />
            <input type="search" className={`${cafeTheme.input} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Order, customer or item" />
          </label>
          <label className="text-xs text-[#a0a0a0]">Status<select className={`${cafeTheme.input} mt-1`} value={status} onChange={(event) => setStatus(event.target.value)}>{TRANSACTION_STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="text-xs text-[#a0a0a0]">Order type<select className={`${cafeTheme.input} mt-1`} value={orderType} onChange={(event) => setOrderType(event.target.value)}>{TRANSACTION_ORDER_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        </div>

        <CafeTransactionOrderList available={available} loading={loading} error={loadError} orders={orders} visibleOrders={visibleOrders}
          onRetry={refresh} onViewDetails={(order) => { setSelectedId(order.id); setDetailsRevision((value) => value + 1); }} />
      </section>

      <section className={`${cafeTheme.card} p-4 sm:p-5`} aria-labelledby="payment-transactions-heading">
        <h2 id="payment-transactions-heading" className="text-lg font-bold">Payment transactions</h2>
        <div className="mt-3 rounded-xl border border-dashed border-[#454545] bg-[#111] p-4 sm:p-5">
          <p className="font-semibold">Payment transaction feed unavailable</p>
          <p className={`${cafeTheme.muted} mt-1 text-sm`}>No authorized Staff-readable Café payment transaction API is available. Order payment-method context is not payment confirmation.</p>
          <p className={`${cafeTheme.muted} mt-2 text-sm`}>Payment reference, authoritative status, amount/date and refund details will appear here only when supplied by the Payment-owned API.</p>
        </div>
      </section>

      {selectedId && <CafeTransactionDetailsPanel order={selectedOrder} isLoading={detailsLoading} error={detailsError}
        onClose={closeDetails} onRetry={() => setDetailsRevision((value) => value + 1)} />}
    </section>
  );
}
