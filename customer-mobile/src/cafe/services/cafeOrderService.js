/**
 * cafeOrderService.js  (Service layer)
 * ------------------------------------------------------------------
 * The ONLY place the cafe screens place, read and cancel orders.
 *
 * RIGHT NOW it keeps orders in memory (lost when the app closes) and
 * works with the pretend wallet, payment and booking services. LATER
 * each function becomes one apiClient call to the backend and the
 * screens do not change.
 *
 * Like the real backend must, this service NEVER trusts the screen: it
 * takes the prices from the menu, calculates the total itself and
 * checks every rule again.
 *
 * DEVELOPMENT ONLY: while DEV_KITCHEN_SIMULATION is true (see
 * constants/cafeConfig.js) a placed order moves along by itself, so
 * order tracking can be shown before the staff app is connected.
 * ------------------------------------------------------------------
 */
import {
  DEV_KITCHEN_SIMULATION,
  DEV_STEP_SECONDS,
  FAKE_NETWORK_DELAY_MS,
  MIN_PICKUP_LEAD_MINUTES,
} from '../constants/cafeConfig';
import { MAX_QUANTITY_PER_ITEM } from '../models/cafeCart';
import {
  ACTIVE_STATUSES,
  MAX_NOTE_LENGTH,
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  canCustomerCancel,
} from '../models/cafeOrder';
import { isWithinCafeHours } from '../models/pickupSlots';
import cafeBookingService from './cafeBookingService';
import { findMenuItemById } from './cafeMenuService';
import cafePaymentService from './cafePaymentService';
import cafeWalletService from './cafeWalletService';

const FIRST_ORDER_NUMBER = 21;

let orders = [];
let orderCounter = FIRST_ORDER_NUMBER;
let kitchenTimers = [];

const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));
const copy = (value) => JSON.parse(JSON.stringify(value));
const pad = (number, size = 2) => String(number).padStart(size, '0');

/** "FC-261027-021": FC, the date as YYMMDD, and a running number. */
function makeOrderNumber(date, counter) {
  const yymmdd = `${pad(date.getFullYear() % 100)}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  return `FC-${yymmdd}-${pad(counter, 3)}`;
}

function findOrder(orderId) {
  const order = orders.find((o) => o.id === orderId);
  if (!order) throw new Error('This order could not be found.');
  return order;
}

function setStatus(order, status, note = '') {
  order.status = status;
  order.statusHistory.push({ status, at: new Date().toISOString(), note });
}

/** DEVELOPMENT ONLY: the pretend kitchen. Moves a new order through accepted, preparing and ready. */
function startKitchenSimulation(orderId) {
  const steps = [ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING, ORDER_STATUS.READY];
  const previous = [ORDER_STATUS.PENDING, ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING];
  steps.forEach((status, index) => {
    const delaySeconds = DEV_STEP_SECONDS * (index === 2 ? 4 : index + 1); // 6s, 12s, 24s
    kitchenTimers.push(
      setTimeout(() => {
        const order = orders.find((o) => o.id === orderId);
        if (order && order.status === previous[index]) setStatus(order, status);
      }, delaySeconds * 1000)
    );
  });
}

const cafeOrderService = {
  /**
   * Places an order.
   *   lines         - [{ menuItemId, quantity }] (prices are ignored on purpose)
   *   pickupAt      - ISO date of the pickup time
   *   paymentMethod - 'wallet' | 'online' | 'cash'
   *   note          - optional message for the kitchen
   *   bookingId     - optional pod booking this order is linked to
   */
  async placeOrder({ lines, pickupAt, paymentMethod, note = '', bookingId = null }) {
    await wait();

    // 1. Check everything.
    if (!Array.isArray(lines) || lines.length === 0) throw new Error('Your cart is empty.');
    if (new Set(lines.map((l) => l.menuItemId)).size !== lines.length) throw new Error('Each drink can only appear once in an order.');
    if (!Object.values(PAYMENT_METHODS).includes(paymentMethod)) throw new Error('Choose how you want to pay.');
    const cleanNote = (note ?? '').trim();
    if (cleanNote.length > MAX_NOTE_LENGTH) throw new Error(`Your note can be at most ${MAX_NOTE_LENGTH} characters.`);

    const items = lines.map(({ menuItemId, quantity }) => {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ITEM) {
        throw new Error(`Each quantity must be a whole number from 1 to ${MAX_QUANTITY_PER_ITEM}.`);
      }
      const menuItem = findMenuItemById(menuItemId);
      if (!menuItem) throw new Error('One of the drinks is no longer on the menu.');
      if (!menuItem.isAvailable) throw new Error(`${menuItem.name} is currently unavailable. Please remove it from your cart.`);
      return {
        menuItemId,
        name: menuItem.name,
        unitPrice: menuItem.price,
        categoryId: menuItem.categoryId,
        emoji: menuItem.emoji,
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

    if (bookingId) {
      const booking = await cafeBookingService.findBooking(bookingId);
      if (!booking) throw new Error('That pod booking could not be found.');
    }

    // 2. Take the payment (nothing is created if this fails).
    const total = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    if (paymentMethod === PAYMENT_METHODS.WALLET) await cafeWalletService.charge(total);
    if (paymentMethod === PAYMENT_METHODS.ONLINE) await cafePaymentService.payOnline(total); // throws if declined or cancelled

    // 3. Create the order.
    const placedAt = now.toISOString();
    const order = {
      id: `fo${orderCounter}`,
      orderNumber: makeOrderNumber(now, orderCounter),
      items,
      note: cleanNote,
      total,
      status: ORDER_STATUS.PENDING,
      rejectionReason: '',
      pickupAt: pickup.toISOString(),
      bookingId,
      paymentMethod,
      paymentStatus: paymentMethod === PAYMENT_METHODS.CASH ? PAYMENT_STATUS.PAY_AT_COUNTER : PAYMENT_STATUS.PAID,
      createdAt: placedAt,
      statusHistory: [{ status: ORDER_STATUS.PENDING, at: placedAt, note: 'Order placed from the mobile app' }],
    };
    orderCounter += 1;
    orders.push(order);

    if (DEV_KITCHEN_SIMULATION) startKitchenSimulation(order.id);
    return copy(order);
  },

  /** One order by id. */
  async getOrder(orderId) {
    await wait();
    return copy(findOrder(orderId));
  },

  /** All of this customer's orders, newest first. */
  async getMyOrders() {
    await wait();
    return copy([...orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  },

  /** The customer cancels an order. Only allowed while the cafe has not accepted it. Paid orders are refunded. */
  async cancelOrder(orderId) {
    await wait();
    const order = findOrder(orderId);
    if (!canCustomerCancel(order)) {
      throw new Error('The cafe has already started on this order, so it can no longer be cancelled here. Please ask the cafe staff.');
    }
    setStatus(order, ORDER_STATUS.CANCELLED, 'Cancelled by the customer');
    if (order.paymentStatus === PAYMENT_STATUS.PAID) {
      if (order.paymentMethod === PAYMENT_METHODS.WALLET) await cafeWalletService.refund(order.total);
      order.paymentStatus = PAYMENT_STATUS.REFUNDED;
    }
    return copy(order);
  },

  /** True while the cafe is still working on the order (used to keep refreshing the tracking screen). */
  isActive: (order) => ACTIVE_STATUSES.includes(order.status),

  /** For automated tests only: forgets every order and stops the pretend kitchen. */
  resetMockData() {
    kitchenTimers.forEach(clearTimeout);
    kitchenTimers = [];
    orders = [];
    orderCounter = FIRST_ORDER_NUMBER;
    cafeWalletService.resetMockData();
    cafePaymentService.resetMockData();
  },
};

export default cafeOrderService;
