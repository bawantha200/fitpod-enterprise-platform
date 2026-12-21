import { useCallback, useEffect, useMemo, useState } from 'react';
import cafeOrderApi from '../services/cafeStaffOrderApi.js';
import { useStaffSession } from '../../../auth/staffSessionContext.js';
import { ACTIVE_STATUSES, FORWARD_STEPS, ORDER_STATUS, ORDER_STATUS_LABELS } from '../../../../shared/models/cafe/cafeOrder.js';

export const ORDER_FILTERS = [
  { key: 'all', label: 'All active', statuses: ACTIVE_STATUSES },
  { key: 'pending', label: 'New', statuses: [ORDER_STATUS.PENDING] },
  { key: 'accepted', label: 'Accepted', statuses: [ORDER_STATUS.ACCEPTED] },
  { key: 'preparing', label: 'Preparing', statuses: [ORDER_STATUS.PREPARING] },
  { key: 'ready', label: 'Ready', statuses: [ORDER_STATUS.READY] },
];

const permissionForStatus = {
  [ORDER_STATUS.PREPARING]: 'cafe.orders.prepare',
  [ORDER_STATUS.READY]: 'cafe.orders.mark_ready',
  [ORDER_STATUS.COMPLETED]: 'cafe.orders.complete',
};

export default function useIncomingOrdersViewModel() {
  const { session, restore } = useStaffSession();
  const permissions = session?.permissions ?? [];
  const hasPermission = (permission) => permissions.includes(permission);
  const available = hasPermission('cafe.orders.read');
  const [orders, setOrders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyOrderId, setBusyOrderId] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [rejectingOrderId, setRejectingOrderId] = useState(null);

  const reload = useCallback(async () => {
    if (!available) { setIsLoading(false); return; }
    setIsLoading(true);
    setLoadError('');
    try {
      setOrders(await cafeOrderApi.listStaffOrders({ bucket: 'incoming', limit: 200, offset: 0 }));
    } catch (error) {
      setLoadError(error.message || 'Could not load the orders.');
      if ([401, 403].includes(error.status)) void restore();
    } finally {
      setIsLoading(false);
    }
  }, [available, restore]);
  useEffect(() => {
    if (!available) return undefined;
    let cancelled = false;
    cafeOrderApi.listStaffOrders({ bucket: 'incoming', limit: 200, offset: 0 })
      .then((data) => { if (!cancelled) setOrders(data); })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(error.message || 'Could not load the orders.');
        if ([401, 403].includes(error.status)) void restore();
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [available, restore]);

  const applyUpdatedOrder = (updated) => {
    setSelectedOrder((selected) => selected?.id === updated.id ? updated : selected);
    setOrders((previous) => ACTIVE_STATUSES.includes(updated.status)
      ? previous.map((order) => order.id === updated.id ? updated : order)
      : previous.filter((order) => order.id !== updated.id));
  };

  const runAction = async (orderId, permission, serviceCall, successMessage) => {
    if (!available || !hasPermission(permission)) return false;
    setBusyOrderId(orderId);
    setActionError('');
    setNotice('');
    try {
      applyUpdatedOrder(await serviceCall());
      setNotice(successMessage);
      return true;
    } catch (error) {
      setActionError(error.message || 'Something went wrong. Please try again.');
      if ([401, 403].includes(error.status)) void restore();
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const acceptOrder = hasPermission('cafe.orders.accept') ? (order) => runAction(
    order.id, 'cafe.orders.accept', () => cafeOrderApi.updateStaffOrderStatus(order.id, ORDER_STATUS.ACCEPTED),
    `Order #${order.orderNumber} accepted.`
  ) : undefined;

  const canAdvanceOrder = (order) => Boolean(permissionForStatus[FORWARD_STEPS[order?.status]?.to]
    && hasPermission(permissionForStatus[FORWARD_STEPS[order.status].to]));
  const advanceOrder = (order) => {
    const step = FORWARD_STEPS[order.status];
    const permission = permissionForStatus[step?.to];
    if (!step || !permission || !hasPermission(permission)) return Promise.resolve(false);
    return runAction(order.id, permission, () => cafeOrderApi.updateStaffOrderStatus(order.id, step.to),
      `Order #${order.orderNumber} marked as ${ORDER_STATUS_LABELS[step.to].toLowerCase()}.`);
  };

  const startReject = hasPermission('cafe.orders.reject') ? (order) => {
    setActionError('');
    setRejectingOrderId(order.id);
  } : undefined;
  const cancelReject = useCallback(() => {
    setRejectingOrderId(null);
    setActionError('');
  }, []);
  const confirmReject = async (reason) => {
    const order = orders.find((item) => item.id === rejectingOrderId);
    if (!order || !hasPermission('cafe.orders.reject')) return false;
    const ok = await runAction(order.id, 'cafe.orders.reject',
      () => cafeOrderApi.updateStaffOrderStatus(order.id, ORDER_STATUS.REJECTED, reason),
      `Order #${order.orderNumber} rejected.`);
    if (ok) setRejectingOrderId(null);
    return ok;
  };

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

  const filters = useMemo(() => ORDER_FILTERS.map((filter) => ({
    key: filter.key,
    label: filter.label,
    count: orders.filter((order) => filter.statuses.includes(order.status)).length,
  })), [orders]);
  const visibleOrders = useMemo(() => {
    const filter = ORDER_FILTERS.find((item) => item.key === activeFilter) ?? ORDER_FILTERS[0];
    return orders.filter((order) => filter.statuses.includes(order.status));
  }, [activeFilter, orders]);

  return {
    visibleOrders, filters, activeFilter, selectedOrder, hasSelectedOrder: Boolean(selectedOrderId),
    detailsLoading, detailsError, reloadDetails, rejectingOrder: orders.find((item) => item.id === rejectingOrderId) ?? null,
    available, isLoading: available && isLoading, loadError, actionError, notice, busyOrderId, setActiveFilter, reload,
    acceptOrder, startReject, advanceOrder, canAdvanceOrder, confirmReject, cancelReject, openDetails, closeDetails,
  };
}
