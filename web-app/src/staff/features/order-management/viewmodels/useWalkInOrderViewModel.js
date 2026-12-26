import { useCallback, useMemo, useState } from 'react';
import { useStaffCafeCatalogue } from '../../cafe-management/useStaffCafeCatalogue.js';
import { useStaffSession } from '../../../auth/staffSessionContext.js';
import cafeOrderApi from '../services/cafeStaffOrderApi.js';
import { MAX_QUANTITY_PER_ITEM, calculateOrderTotal } from '../../../../shared/models/cafe/cafeOrder.js';

export const ALL_CATEGORIES = 'all';
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export default function useWalkInOrderViewModel() {
  const { session, restore } = useStaffSession();
  const canSubmit = Boolean(session?.permissions.includes('cafe.orders.create_walk_in'));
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
  const clearOrder = () => {
    setCart([]);
    setCustomerName('');
    setNotes('');
    setPromoCode('');
    setSubmitError('');
  };
  const startReview = () => {
    if (!canSubmit || cart.length === 0 || customerName.trim() === '') return;
    setSubmitError('');
    setIsReviewing(true);
  };
  const backToEditing = useCallback(() => {
    setIsReviewing(false);
    setSubmitError('');
  }, []);
  const updatePromoCode = (value) => {
    setPromoCode(value);
    setSubmitError('');
  };

  const submitOrder = async () => {
    if (!canSubmit || isSubmitting) return false;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const availableIds = new Set(menuItems.filter((item) => item.isAvailable).map((item) => item.id));
      if (cart.some((line) => !availableIds.has(line.menuItemId))) {
        throw new Error('The menu changed while you were preparing this order. Remove unavailable items and try again.');
      }
      const order = await cafeOrderApi.createWalkInOrder({
        items: cart.map(({ menuItemId, quantity }) => ({ menuItemId, quantity })),
        customerName: customerName.trim(),
        notes: notes.trim(),
        promoCode: promoCode.trim(),
      });
      setCreatedOrder(order);
      setIsReviewing(false);
      clearOrder();
      return true;
    } catch (error) {
      setSubmitError(error.message || 'Could not submit the order. Please try again.');
      if ([401, 403].includes(error.status)) void restore();
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };
  const startNewOrder = () => setCreatedOrder(null);

  const categoryNames = useMemo(() => Object.fromEntries(categories.map((category) => [category.id, category.name])), [categories]);
  const visibleMenuItems = useMemo(() => {
    const search = searchText.trim().toLowerCase();
    return menuItems.filter((item) => item.isAvailable
      && (selectedCategoryId === ALL_CATEGORIES || item.categoryId === selectedCategoryId)
      && (search === '' || item.name.toLowerCase().includes(search)));
  }, [menuItems, searchText, selectedCategoryId]);
  const orderLines = useMemo(() => cart.map((line) => {
    const item = menuItems.find((menuItem) => menuItem.id === line.menuItemId);
    if (!item) return null;
    return {
      menuItemId: item.id,
      name: item.name,
      unitPrice: item.sellingPrice,
      quantity: line.quantity,
      lineTotal: item.sellingPrice * line.quantity,
    };
  }).filter(Boolean), [cart, menuItems]);
  const orderTotal = useMemo(() => calculateOrderTotal(orderLines), [orderLines]);
  const canReview = canSubmit && orderLines.length > 0 && customerName.trim().length > 0;
  const quantityInOrder = (menuItemId) => cart.find((line) => line.menuItemId === menuItemId)?.quantity ?? 0;

  return {
    categories, categoryNames, visibleMenuItems, isLoadingMenu, menuError, categoriesError, selectedCategoryId, searchText,
    setSelectedCategoryId, setSearchText, reloadMenu, orderLines, orderTotal, canReview,
    customerName, notes, promoCode, setPromoCode: updatePromoCode, setCustomerName, setNotes, quantityInOrder, addItem, changeQuantity,
    removeItem, clearOrder, isReviewing, isSubmitting, canSubmit, submitError, createdOrder,
    startReview, backToEditing, submitOrder, startNewOrder,
  };
}
