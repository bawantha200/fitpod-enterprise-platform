import { useCallback, useEffect, useMemo, useState } from 'react';
import cafeOrderApi from '../services/cafeStaffOrderApi.js';
import { useStaffSession } from '../../../auth/staffSessionContext.js';
import { FINISHED_STATUSES, ORDER_STATUS, orderMatchesSearch } from '../../../../shared/models/cafe/cafeOrder.js';
import { ORDER_SOURCE_FILTERS } from '../../../../shared/models/cafe/cafeOrderFilters.js';

export const HISTORY_STATUS_FILTERS = [
  { key: 'all', label: 'All finished', statuses: FINISHED_STATUSES },
  { key: 'legacy', label: 'Legacy review', statuses: Object.values(ORDER_STATUS) },
  { key: 'completed', label: 'Completed', statuses: [ORDER_STATUS.COMPLETED] },
  { key: 'rejected', label: 'Rejected', statuses: [ORDER_STATUS.REJECTED] },
  { key: 'cancelled', label: 'Cancelled', statuses: [ORDER_STATUS.CANCELLED] },
];

export default function useOrderHistoryViewModel() {
  const { session, restore } = useStaffSession();
  const available = Boolean(session?.permissions.includes('cafe.orders.read'));
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilterKey, setStatusFilterKey] = useState('all');
  const bucket = statusFilterKey === 'legacy' ? 'legacy' : 'history';
  const [sourceFilterKey, setSourceFilterKey] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');

  const reload = useCallback(async () => {
    if (!available) { setIsLoading(false); return; }
    setIsLoading(true);
    setLoadError('');
    try {
      setOrders(await cafeOrderApi.listStaffOrders({ bucket, limit: 200, offset: 0 }));
    } catch (error) {
      setLoadError(error.message || 'Could not load the order history.');
      if ([401, 403].includes(error.status)) void restore();
    } finally {
      setIsLoading(false);
    }
  }, [available, restore, bucket]);
  useEffect(() => {
    if (!available) return undefined;
    let cancelled = false;
    cafeOrderApi.listStaffOrders({ bucket, limit: 200, offset: 0 })
      .then((data) => { if (!cancelled) setOrders(data); })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(error.message || 'Could not load the order history.');
        if ([401, 403].includes(error.status)) void restore();
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [available, restore, bucket]);

  const hasActiveFilters = statusFilterKey !== 'all' || sourceFilterKey !== 'all' || searchText.trim() !== '';
  const resetFilters = () => {
    setStatusFilterKey('all');
    setSourceFilterKey('all');
    setSearchText('');
  };
  const visibleOrders = useMemo(() => {
    const statusFilter = HISTORY_STATUS_FILTERS.find((filter) => filter.key === statusFilterKey) ?? HISTORY_STATUS_FILTERS[0];
    const sourceFilter = ORDER_SOURCE_FILTERS.find((filter) => filter.key === sourceFilterKey) ?? ORDER_SOURCE_FILTERS[0];
    return orders.filter((order) => (statusFilterKey !== 'legacy' || order.legacy) && statusFilter.statuses.includes(order.status)
      && (sourceFilter.source === null || order.source === sourceFilter.source)
      && orderMatchesSearch(order, searchText));
  }, [orders, searchText, sourceFilterKey, statusFilterKey]);

  const openDetails = async (order) => {
    setSelectedOrderId(order.id);
    setSelectedOrder(null);
    setDetailsLoading(true);
    setDetailsError('');
    try { setSelectedOrder(await cafeOrderApi.getStaffOrder(order.id)); }
    catch (error) {
      setDetailsError(error.message || 'Could not load order details.');
      if ([401, 403].includes(error.status)) void restore();
    } finally { setDetailsLoading(false); }
  };
  const closeDetails = useCallback(() => { setSelectedOrderId(null); setSelectedOrder(null); }, []);
  const reloadDetails = useCallback(async () => {
    if (!selectedOrderId) return;
    setDetailsLoading(true);
    setDetailsError('');
    try { setSelectedOrder(await cafeOrderApi.getStaffOrder(selectedOrderId)); }
    catch (error) {
      setDetailsError(error.message || 'Could not load order details.');
      if ([401, 403].includes(error.status)) void restore();
    } finally { setDetailsLoading(false); }
  }, [restore, selectedOrderId]);

  return {
    visibleOrders, totalCount: orders.length, selectedOrder, hasSelectedOrder: Boolean(selectedOrderId),
    detailsLoading, detailsError, reloadDetails, available, isLoading: available && isLoading, loadError,
    statusFilterKey, sourceFilterKey, searchText, hasActiveFilters,
    setStatusFilterKey, setSourceFilterKey, setSearchText, resetFilters, reload, openDetails, closeDetails,
  };
}
