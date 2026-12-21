/** Admin order list state backed by the authenticated Café order API. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import useCafeOrderApi from '../../cafe-management/viewmodels/useCafeOrderApi.js';
import {
  ACTIVE_STATUSES,
  ORDER_STATUS,
  ORDER_STATUS_LABELS,
  orderMatchesSearch,
} from '../../../../shared/models/cafe/cafeOrder.js';
import { ORDER_SOURCE_FILTERS } from '../../../../shared/models/cafe/cafeOrderFilters.js';

export const ORDER_STATUS_FILTERS = [
  { key: 'all', label: 'All statuses', status: null },
  ...Object.values(ORDER_STATUS).map((status) => ({ key: status, label: ORDER_STATUS_LABELS[status], status })),
];

const PAGE_SIZE = 100;
const dateStart = (date) => date ? new Date(`${date}T00:00:00`).toISOString() : undefined;
const dateEndExclusive = (date) => {
  if (!date) return undefined;
  const end = new Date(`${date}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return end.toISOString();
};

export default function useAllOrdersViewModel() {
  const api = useCafeOrderApi();
  const [statusFilterKey, setStatusFilterKey] = useState('all');
  const [sourceFilterKey, setSourceFilterKey] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [offset, setOffset] = useState(0);
  const [reloadCount, setReloadCount] = useState(0);
  const requestKey = JSON.stringify([statusFilterKey, sourceFilterKey, fromDate, toDate, offset, reloadCount]);
  const [result, setResult] = useState({ key: null, orders: [], error: '', hasNextPage: false });
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const sourceFilter = ORDER_SOURCE_FILTERS.find((filter) => filter.key === sourceFilterKey);
    api.listAdminOrders({
      status: statusFilterKey === 'all' ? undefined : statusFilterKey,
      orderType: sourceFilter?.source || undefined,
      from: dateStart(fromDate),
      to: dateEndExclusive(toDate),
      limit: PAGE_SIZE + 1,
      offset,
    }, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, orders: loaded.slice(0, PAGE_SIZE), hasNextPage: loaded.length > PAGE_SIZE, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, orders: [], hasNextPage: false, error: error.message || 'Could not load the orders.' });
      });
    return () => controller.abort();
  }, [api, statusFilterKey, sourceFilterKey, fromDate, toDate, offset, reloadCount, requestKey]);

  const isCurrentResult = result.key === requestKey;
  const orders = useMemo(() => (isCurrentResult ? result.orders : []), [isCurrentResult, result.orders]);
  const isLoading = !isCurrentResult;
  const loadError = isCurrentResult ? result.error : '';
  const hasNextPage = isCurrentResult && result.hasNextPage;
  const reload = useCallback(() => setReloadCount((value) => value + 1), []);
  const changeFilter = (setter) => (value) => { setter(value); setOffset(0); };
  const resetFilters = () => {
    setStatusFilterKey('all'); setSourceFilterKey('all'); setSearchText('');
    setFromDate(''); setToDate(''); setOffset(0);
  };
  const hasActiveFilters = statusFilterKey !== 'all' || sourceFilterKey !== 'all'
    || searchText.trim() !== '' || fromDate !== '' || toDate !== '';
  const visibleOrders = useMemo(() => orders.filter((order) => orderMatchesSearch(order, searchText)), [orders, searchText]);
  const summary = useMemo(() => ({
    total: orders.length,
    inProgress: orders.filter((order) => ACTIVE_STATUSES.includes(order.status)).length,
    completed: orders.filter((order) => order.status === ORDER_STATUS.COMPLETED).length,
    notFulfilled: orders.filter((order) => order.status === ORDER_STATUS.REJECTED || order.status === ORDER_STATUS.CANCELLED).length,
  }), [orders]);

  const openDetails = async (order) => {
    setSelectedOrderId(order.id); setSelectedOrder(null); setDetailsLoading(true); setDetailsError('');
    try { setSelectedOrder(await api.getAdminOrder(order.id)); }
    catch (error) { setDetailsError(error.message || 'Could not load order details.'); }
    finally { setDetailsLoading(false); }
  };
  const closeDetails = useCallback(() => { setSelectedOrderId(null); setSelectedOrder(null); }, []);
  const reloadDetails = async () => {
    if (!selectedOrderId) return;
    setDetailsLoading(true); setDetailsError('');
    try { setSelectedOrder(await api.getAdminOrder(selectedOrderId)); }
    catch (error) { setDetailsError(error.message || 'Could not load order details.'); }
    finally { setDetailsLoading(false); }
  };

  return {
    visibleOrders, summary, totalCount: orders.length, selectedOrder, hasSelectedOrder: !!selectedOrderId,
    isLoading, loadError, detailsLoading, detailsError, reloadDetails,
    statusFilterKey, sourceFilterKey, searchText, fromDate, toDate, offset,
    hasNextPage, hasPreviousPage: offset > 0,
    hasActiveFilters,
    setStatusFilterKey: changeFilter(setStatusFilterKey),
    setSourceFilterKey: changeFilter(setSourceFilterKey),
    setSearchText, setFromDate: changeFilter(setFromDate), setToDate: changeFilter(setToDate),
    nextPage: () => setOffset((value) => value + PAGE_SIZE),
    previousPage: () => setOffset((value) => Math.max(0, value - PAGE_SIZE)),
    resetFilters, reload, openDetails, closeDetails,
  };
}
