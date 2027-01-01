import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { walkInTab, submitWalkIn, walkInKey } from '../services/walkInRecovery.js';
import { useStaffCafeCatalogue } from '../../cafe-management/useStaffCafeCatalogue.js';
import { useStaffSession } from '../../../auth/staffSessionContext.js';
import { createCafeStaffOrderApi } from '../services/cafeStaffOrderApi.js';
import { MAX_QUANTITY_PER_ITEM, calculateOrderTotal } from '../../../../shared/models/cafe/cafeOrder.js';

export const ALL_CATEGORIES = 'all';
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export default function useWalkInOrderViewModel() {
  const { session, restore } = useStaffSession();
  const key = walkInKey(session?.id);
  const [initial] = useState(() => walkInTab.initial(key));
  const observation = useRef(initial);
  const contention = useRef(null);
  const [retainedLines, setRetainedLines] = useState(null);
  const [recovery, setRecovery] = useState(initial.state);
  const api = useMemo(() => createCafeStaffOrderApi(undefined, session?.id), [session?.id]);
  const canReadOrders = Boolean(session?.permissions.includes('cafe.orders.read'));
  const canSubmit = recovery === 'ready' && Boolean(session?.permissions.includes('cafe.orders.create_walk_in'));
  const busy = useRef(false);
  const confirmation = useRef(null);
  const active = useRef(false);
  const syncRecovery = useCallback((previous, event) => {
    const next = walkInTab.observe(key, previous, event);
    observation.current = next;
    const pending = contention.current;
    if (pending && !pending.outcome && pending.key === key) {
      // Contention can precede the owner's first write. Bind only once.
      pending.marker ??= next.marker;
      if (next.state === 'ready') {
        // Only private evidence for this exact attempt permits correcting this cart.
        if (pending.marker && pending.marker === previous.marker && next.outcome === 'rejected') {
          contention.current = null;
          setRetainedLines(null);
        } else {
          pending.outcome = next.outcome === 'confirmed' ? 'confirmed' : 'unknown';
        }
      }
    }
    setRecovery(next.state === 'ready' && contention.current ? 'retained' : next.state);
  }, [key]);
  useLayoutEffect(() => {
    active.current = canSubmit;
    const sync = event => {
      if (busy.current) return;
      syncRecovery(observation.current, event);
    };
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', sync);
    const unsubscribe = walkInTab.subscribe(key, () => observation.current.marker, sync);
    sync();
    return () => {
      active.current = false;
      unsubscribe();
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, [key, canSubmit, syncRecovery]);
  const editable = () => active.current && !busy.current && !contention.current && observation.current.state === 'ready';
  const { categories, items: menuItems, loading: isLoadingMenu, itemsError: menuError, categoriesError, reload: reloadMenu } = useStaffCafeCatalogue();
  const [selectedCategoryId, setSelectedCategoryId] = useState(ALL_CATEGORIES);
  const [searchText, setSearchText] = useState('');
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [isReviewing, setIsReviewing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [createdOrder, setCreatedOrder] = useState(null);

  const addItem = (menuItem) => {
    if (!menuItem.isAvailable) return;
    setCart((previous) => {
      const existing = previous.find((line) => line.menuItemId === menuItem.id);
      if (!existing) return [...previous, { menuItemId: menuItem.id, quantity: 1 }];
      return previous.map((line) => line.menuItemId === menuItem.id
        ? { ...line, quantity: clamp(line.quantity + 1, 1, MAX_QUANTITY_PER_ITEM) } : line);
    });
  };
  const changeQuantity = (menuItemId, change) => setCart((previous) => previous.map((line) => line.menuItemId === menuItemId
    ? { ...line, quantity: clamp(line.quantity + change, 1, MAX_QUANTITY_PER_ITEM) } : line));
  const removeItem = (menuItemId) => setCart((previous) => previous.filter((line) => line.menuItemId !== menuItemId));
  const resetCart = () => {
    setCart([]);
    setCustomerName('');
    setNotes('');
    setPromoCode('');
    setSubmitError('');
  };
  const startReview = () => {
    if (!editable() || cart.length === 0 || customerName.trim() === '') return;
    setSubmitError('');
    setIsReviewing(true);
  };
  const backToEditing = useCallback(() => {
    if (!active.current || busy.current) return;
    setIsReviewing(false);
    setSubmitError('');
  }, []);
  const updatePromoCode = (value) => {
    if (!editable()) return;
    setPromoCode(value);
    setSubmitError('');
  };

  const submitOrder = async () => {
    if (!editable() || !isReviewing || !canReview) return false;
    busy.current = true;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const availableIds = new Set(menuItems.filter((item) => item.isAvailable).map((item) => item.id));
      if (cart.some((line) => !availableIds.has(line.menuItemId))) {
        setSubmitError('The menu changed while you were preparing this order. Remove unavailable items and try again.');
        busy.current = false;
        return false;
      }
      const submission = {
        items: cart.map(({ menuItemId, quantity }) => ({ menuItemId, quantity })),
        customerName: customerName.trim(),
        notes: notes.trim(),
        promoCode: promoCode.trim(),
      };
      const result = await submitWalkIn(key, submission, () => active.current, api.createWalkInOrder, walkInTab);
      if (result.state === 'contended') {
        // Keep this cart read-only even after the competing lock is released.
        contention.current = { key, marker: result.observation.marker };
        setRetainedLines(orderLines);
        busy.current = false;
        setIsReviewing(false);
        syncRecovery(result.observation);
        return false;
      }
      if (!active.current) return false;
      if (result.state !== 'ready') {
        if (result.cleaned) {
          busy.current = false;
          setSubmitError('The order was not sent. This device could not save the reservation.');
        }
        setRecovery(result.state);
        return false;
      }
      if (result.error) {
        busy.current = false;
        setSubmitError(result.error.message || 'Review the order details.');
        if ([401, 403].includes(result.error.status)) void restore();
        return false;
      }
      confirmation.current = result.order;
      setCreatedOrder(result.order);
      setIsReviewing(false);
      resetCart();
      return true;
    } finally {
      setIsSubmitting(false);
    }
  };
  const startNewOrder = () => {
    if (!createdOrder || confirmation.current !== createdOrder || !active.current) return;
    confirmation.current = null;
    busy.current = false;
    setCreatedOrder(null);
  };

  const categoryNames = useMemo(() => Object.fromEntries(categories.map((category) => [category.id, category.name])), [categories]);
  const visibleMenuItems = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    return menuItems.filter((item) => item.isAvailable
      && (selectedCategoryId === ALL_CATEGORIES || item.categoryId === selectedCategoryId)
      && (search === '' || item.name.toLowerCase().includes(search)));
  }, [menuItems, searchText, selectedCategoryId]);
  const orderLines = useMemo(() => retainedLines ?? cart.map((line) => {
    const item = menuItems.find((menuItem) => menuItem.id === line.menuItemId);
    if (!item) return null;
    return {
      menuItemId: item.id,
      name: item.name,
      unitPrice: item.sellingPrice,
      quantity: line.quantity,
      lineTotal: item.sellingPrice * line.quantity,
    };
  }).filter(Boolean), [cart, menuItems, retainedLines]);
  const orderTotal = useMemo(() => calculateOrderTotal(orderLines), [orderLines]);
  const canReview = canSubmit && orderLines.length > 0 && customerName.trim().length > 0;
  const quantityInOrder = (menuItemId) => cart.find((line) => line.menuItemId === menuItemId)?.quantity ?? 0;

  const guard = (action) => (...args) => {
    if (editable()) action(...args);
  };
  return {
    categories, categoryNames, visibleMenuItems, isLoadingMenu, menuError, categoriesError, selectedCategoryId, searchText,
    setSelectedCategoryId, setSearchText, reloadMenu, orderLines, orderTotal, canReview,
    customerName, notes, promoCode, setPromoCode: updatePromoCode, setCustomerName: guard(setCustomerName),
    setNotes: guard(setNotes), quantityInOrder, addItem: guard(addItem), changeQuantity: guard(changeQuantity),
    removeItem: guard(removeItem), clearOrder: guard(resetCart), isReviewing, isSubmitting, canSubmit, submitError, createdOrder,
    recovery, canReadOrders,
    startReview, backToEditing, submitOrder, startNewOrder,
  };
}
