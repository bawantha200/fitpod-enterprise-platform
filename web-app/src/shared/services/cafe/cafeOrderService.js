/**
 * cafeOrderService.js  (Service layer)
 * ------------------------------------------------------------------
 * The ONLY place the cafe screens get order data from.
 *
 * RIGHT NOW it works on fake in-memory data (mockOrders.js), with a
 * short delay to imitate a network call. Changes last until the page
 * is refreshed.
 *
 * LATER, when the backend is ready, each function below is replaced
 * by a call to apiClient (e.g. apiClient.get('/cafe/orders')). Because
 * the screens only call THESE functions, nothing else has to change.
 * ------------------------------------------------------------------
 */
import { createMockOrders } from '../../fixtures/cafe/mockOrders';
import {
  ACTIVE_STATUSES,
  FINISHED_STATUSES,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_QUANTITY_PER_ITEM,
  ORDER_SOURCE,
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  calculateOrderTotal,
  canTransition,
  getLastUpdated,
} from '../../models/cafe/cafeOrder';
import { findMenuItemById } from './cafeMenuService';
import { DEMO_CUSTOMER } from '../../constants/demoCustomer.js';
import { MIN_PICKUP_LEAD_MINUTES } from '../../constants/cafeSettings.js';
import { isWithinCafeHours } from '../../models/cafe/pickupSlots.js';
import cafeBookingService from './cafeBookingService';
import cafePaymentService from './cafePaymentService';
import cafeWalletService from './cafeWalletService';

const FAKE_DELAY_MS = 300;

let orders = createMockOrders();

/** Pretend to wait for the network. */
const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_DELAY_MS));

/** Return a copy so screens can never change our stored data by accident. */
const copy = (value) => JSON.parse(JSON.stringify(value));

function findOrder(orderId) {
  const order = orders.find((o) => o.id === orderId);
  if (!order) throw new Error('This order could not be found. Please refresh the page.');
  return order;
}

/** Applies a status change if the rules allow it, and records it in the history. */
function applyStatus(order, newStatus, note = '') {
  if (!canTransition(order.status, newStatus)) {
    throw new Error(`This order is already "${order.status}", so it cannot be changed to "${newStatus}".`);
  }
  order.status = newStatus;
  order.statusHistory.push({ status: newStatus, at: new Date().toISOString(), note });
}

/** The next order number (one running number for walk-in and online orders). */
const nextOrderNumber = () => orders.reduce((max, o) => Math.max(max, Number(o.orderNumber)), 1000) + 1;

/**
 * Marks a paid order as "refunded" RIGHT NOW, in the same step as its new
 * status (so nobody can ever see "cancelled but still paid"), and returns
 * how much must go back to the customer's wallet (0 if nothing). The money
 * itself is moved by the caller straight afterwards.
 */
function markRefunded(order) {
  if (order.paymentStatus !== PAYMENT_STATUS.PAID) return 0;
  order.paymentStatus = PAYMENT_STATUS.REFUNDED;
  return order.paymentMethod === PAYMENT_METHODS.WALLET ? order.total : 0;
}

const cafeOrderService = {
  /** Orders that still need work, oldest first (the kitchen queue). */
  async getIncomingOrders() {
    await wait();
    const incoming = orders
      .filter((o) => ACTIVE_STATUSES.includes(o.status))
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return copy(incoming);
  },

  /** Every order, in any status, newest first (used by the Admin "All Orders" page). */
  async getAllOrders() {
    await wait();
    const sorted = [...orders].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt) || Number(b.orderNumber) - Number(a.orderNumber)
    );
    return copy(sorted);
  },

  /** Finished orders (completed, rejected, cancelled), most recently updated first. */
  async getOrderHistory() {
    await wait();
    const finished = orders
      .filter((o) => FINISHED_STATUSES.includes(o.status))
      .sort((a, b) => new Date(getLastUpdated(b)) - new Date(getLastUpdated(a)));
    return copy(finished);
  },

  /**
   * Staff creates an order for a customer standing at the counter.
   * `items` is a list of { menuItemId, quantity }. A customer name is
   * REQUIRED (so we know who the order is for); notes are optional.
   * The PRICES come from the menu here (never from the screen) and the
   * total is calculated here too. A walk-in order starts as "accepted",
   * because the staff member is already serving the customer.
   */
  async createWalkInOrder({ items, notes = '', customerName = '' }) {
    await wait();

    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Add at least one item to the order.');
    }
    if (new Set(items.map((i) => i.menuItemId)).size !== items.length) {
      throw new Error('Each item can only appear once. Change its quantity instead.');
    }
    const cleanNotes = notes.trim();
    const cleanName = customerName.trim();
    if (!cleanName) throw new Error('Please enter the customer name.');
    if (cleanNotes.length > MAX_NOTE_LENGTH) throw new Error(`Notes can be at most ${MAX_NOTE_LENGTH} characters.`);
    if (cleanName.length > MAX_CUSTOMER_NAME_LENGTH) {
      throw new Error(`The customer name can be at most ${MAX_CUSTOMER_NAME_LENGTH} characters.`);
    }

    const orderItems = items.map(({ menuItemId, quantity }) => {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
        throw new Error(`Each quantity must be a whole number from 1 to ${MAX_QUANTITY_PER_ITEM}.`);
      }
      const menuItem = findMenuItemById(menuItemId);
      if (!menuItem) throw new Error('One of the items is no longer on the menu.');
      if (!menuItem.isAvailable) throw new Error(`${menuItem.name} is currently unavailable.`);
      return { menuItemId, name: menuItem.name, unitPrice: menuItem.price, categoryId: menuItem.categoryId, quantity };
    });

    const now = new Date().toISOString();
    const nextNumber = nextOrderNumber();
    const order = {
      id: `o${nextNumber}`,
      orderNumber: String(nextNumber),
      source: ORDER_SOURCE.WALK_IN,
      customerName: cleanName,
      items: orderItems,
      notes: cleanNotes,
      total: calculateOrderTotal(orderItems),
      status: ORDER_STATUS.ACCEPTED,
      rejectionReason: '',
      createdAt: now,
      statusHistory: [
        { status: ORDER_STATUS.PENDING, at: now, note: 'Walk-in order created by staff' },
        { status: ORDER_STATUS.ACCEPTED, at: now, note: '' },
      ],
    };
    orders.push(order);
    return copy(order);
  },

  /**
   * A CUSTOMER places an order online (website or mobile app).
   *   lines         - [{ menuItemId, quantity }] (prices are ignored on purpose)
   *   pickupAt      - ISO date of the pickup time
   *   paymentMethod - 'wallet' | 'online' (card)
   *   note          - optional message for the kitchen
   *   bookingId     - optional pod booking this order is linked to
   * The service takes the prices from the menu, works out the total and takes
   * the payment BEFORE the order is created. The order then appears in the
   * staff "Incoming Orders" as "New".
   */
  async placeCustomerOrder({ lines, pickupAt, paymentMethod, note = '', bookingId = null }) {
    await wait();

    // 1. Check everything.
    if (!Array.isArray(lines) || lines.length === 0) throw new Error('Your cart is empty.');
    if (new Set(lines.map((l) => l.menuItemId)).size !== lines.length) throw new Error('Each item can only appear once in an order.');
    if (!Object.values(PAYMENT_METHODS).includes(paymentMethod)) throw new Error('Choose how you want to pay.');
    const cleanNote = (note ?? '').trim();
    if (cleanNote.length > MAX_NOTE_LENGTH) throw new Error(`Your note can be at most ${MAX_NOTE_LENGTH} characters.`);

    const items = lines.map(({ menuItemId, quantity }) => {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
        throw new Error(`Each quantity must be a whole number from 1 to ${MAX_QUANTITY_PER_ITEM}.`);
      }
      const menuItem = findMenuItemById(menuItemId);
      if (!menuItem) throw new Error('One of the items is no longer on the menu.');
      if (!menuItem.isAvailable) throw new Error(`${menuItem.name} is currently unavailable. Please remove it from your cart.`);
      return {
        menuItemId,
        name: menuItem.name,
        unitPrice: menuItem.price,
        categoryId: menuItem.categoryId,
        emoji: menuItem.emoji ?? null,
        imageUrl: menuItem.imageUrl ?? null,
        quantity,
      };
    });

    const now = new Date();
    const pickup = new Date(pickupAt);
    if (Number.isNaN(pickup.getTime())) throw new Error('Choose a pickup time.');
    if (pickup.getTime() < now.getTime() + (MIN_PICKUP_LEAD_MINUTES - 1) * 60 * 1000) {
      throw new Error('That pickup time is too soon or has passed. Please choose a later time.');
    }
    if (!isWithinCafeHours(pickup)) throw new Error('The cafe is closed at that time. Please choose another pickup time.');

    if (bookingId && !(await cafeBookingService.findBooking(bookingId))) throw new Error('That pod booking could not be found.');

    // 2. Take the payment (nothing is created if this fails).
    const total = calculateOrderTotal(items);
    if (paymentMethod === PAYMENT_METHODS.WALLET) await cafeWalletService.charge(total);
    if (paymentMethod === PAYMENT_METHODS.ONLINE) await cafePaymentService.payOnline(total); // throws if declined or cancelled

    // 3. Create the order.
    const placedAt = now.toISOString();
    const number = nextOrderNumber();
    const order = {
      id: `o${number}`,
      orderNumber: String(number),
      source: ORDER_SOURCE.MOBILE,
      customerId: DEMO_CUSTOMER.id,
      customerName: DEMO_CUSTOMER.fullName,
      items,
      notes: cleanNote,
      total,
      status: ORDER_STATUS.PENDING,
      rejectionReason: '',
      pickupAt: pickup.toISOString(),
      bookingId,
      paymentMethod,
      paymentStatus: PAYMENT_STATUS.PAID, // the payment above worked, otherwise we would not be here
      createdAt: placedAt,
      statusHistory: [{ status: ORDER_STATUS.PENDING, at: placedAt, note: 'Order placed online' }],
    };
    orders.push(order);
    return copy(order);
  },

  /** One of the logged-in customer's orders (the tracking page). */
  async getCustomerOrder(orderId) {
    await wait();
    const order = orders.find((o) => o.id === orderId && o.customerId === DEMO_CUSTOMER.id);
    if (!order) throw new Error('This order could not be found.');
    return copy(order);
  },

  /** All of the logged-in customer's orders, newest first ("My orders"). */
  async getCustomerOrders() {
    await wait();
    const mine = orders
      .filter((o) => o.customerId === DEMO_CUSTOMER.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return copy(mine);
  },

  /** The customer cancels their order. Only allowed while the cafe has not accepted it. Paid orders are refunded. */
  async cancelCustomerOrder(orderId) {
    await wait();
    const order = orders.find((o) => o.id === orderId && o.customerId === DEMO_CUSTOMER.id);
    if (!order) throw new Error('This order could not be found.');
    if (order.status !== ORDER_STATUS.PENDING) {
      throw new Error('The cafe has already started on this order, so it can no longer be cancelled here. Please ask the cafe staff.');
    }
    applyStatus(order, ORDER_STATUS.CANCELLED, 'Cancelled by the customer');
    const walletRefund = markRefunded(order); // status and payment change together
    if (walletRefund > 0) await cafeWalletService.refund(walletRefund);
    return copy(order);
  },

  /** Staff accepts a new order. */
  async acceptOrder(orderId) {
    await wait();
    const order = findOrder(orderId);
    applyStatus(order, ORDER_STATUS.ACCEPTED);
    return copy(order);
  },

  /** Staff rejects a new order. A written reason is REQUIRED. */
  async rejectOrder(orderId, reason) {
    await wait();
    const cleanReason = (reason ?? '').trim();
    if (!cleanReason) throw new Error('Please enter a reason for rejecting this order.');
    const order = findOrder(orderId);
    applyStatus(order, ORDER_STATUS.REJECTED, cleanReason);
    order.rejectionReason = cleanReason;
    const walletRefund = markRefunded(order); // a customer who already paid gets the money back
    if (walletRefund > 0) await cafeWalletService.refund(walletRefund);
    return copy(order);
  },

  /** Moves an order forward: preparing, ready or completed. */
  async updateOrderStatus(orderId, newStatus) {
    await wait();
    const order = findOrder(orderId);
    applyStatus(order, newStatus);
    return copy(order);
  },

  /** For automated tests only: puts the fake data back to its start. */
  resetMockData() {
    orders = createMockOrders();
    cafeWalletService.resetMockData();
    cafePaymentService.resetMockData();
  },
};

export default cafeOrderService;
