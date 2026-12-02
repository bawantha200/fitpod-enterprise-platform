/**
 * cafeOrder.js  (Model layer)
 * ------------------------------------------------------------------
 * What a cafe order IS and how it is shown to the customer. Plain
 * functions, no React. The status words are the same as in the staff
 * web app, so both apps talk about the same order.
 *
 * Order shape:
 * {
 *   id, orderNumber,               // orderNumber looks like "FC-261027-021"
 *   items: [{ menuItemId, name, unitPrice, quantity, categoryId, emoji }],
 *   note, total,
 *   status,                        // one of ORDER_STATUS
 *   rejectionReason,
 *   pickupAt,                      // ISO date: when the customer will collect it
 *   bookingId,                     // pod booking this order is linked to, or null
 *   paymentMethod, paymentStatus,  // see below
 *   statusHistory: [{ status, at, note }]
 * }
 * ------------------------------------------------------------------
 */
import { formatClock, formatFullDate, formatPickupSentence } from './cafeTime';

export const ORDER_STATUS = {
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  PREPARING: 'preparing',
  READY: 'ready',
  COMPLETED: 'completed',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
};

/** Statuses of orders the cafe is still working on. */
export const ACTIVE_STATUSES = [ORDER_STATUS.PENDING, ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING, ORDER_STATUS.READY];

export const PAYMENT_METHODS = { WALLET: 'wallet', ONLINE: 'online', CASH: 'cash' };

export const PAYMENT_METHOD_LABELS = {
  [PAYMENT_METHODS.WALLET]: 'FitPod Wallet',
  [PAYMENT_METHODS.ONLINE]: 'PayHere Card Payment',
  [PAYMENT_METHODS.CASH]: 'Cash at the counter',
};

export const PAYMENT_STATUS = { PAID: 'paid', PAY_AT_COUNTER: 'pay_at_counter', REFUNDED: 'refunded' };

export const MAX_NOTE_LENGTH = 200;

/** A customer may cancel only while the cafe has not accepted the order yet. */
export const canCustomerCancel = (order) => order.status === ORDER_STATUS.PENDING;

/** How far along the three-step tracker an order is (0 = Received ... 3 = all done). */
const STAGE = {
  [ORDER_STATUS.PENDING]: 0,
  [ORDER_STATUS.ACCEPTED]: 1,
  [ORDER_STATUS.PREPARING]: 1,
  [ORDER_STATUS.READY]: 2,
  [ORDER_STATUS.COMPLETED]: 3,
};

/** The time an order reached a status ("09:36 AM"), or '' if it never did. */
function timeOf(order, ...statuses) {
  const entry = order.statusHistory.find((e) => statuses.includes(e.status));
  return entry ? formatClock(entry.at) : '';
}

/**
 * The Received / Preparing / Ready tracker.
 * Returns [{ key, label, state: 'done' | 'current' | 'upcoming', caption }],
 * or null for rejected and cancelled orders (they have no tracker).
 */
export function getTrackerSteps(order) {
  const stage = STAGE[order.status];
  if (stage === undefined) return null;

  const steps = [
    { key: 'received', label: 'Received', doneAt: timeOf(order, ORDER_STATUS.PENDING), current: 'Waiting for the cafe' },
    { key: 'preparing', label: 'Preparing', doneAt: timeOf(order, ORDER_STATUS.PREPARING, ORDER_STATUS.ACCEPTED), current: 'In progress' },
    { key: 'ready', label: 'Ready', doneAt: timeOf(order, ORDER_STATUS.READY), current: 'Collect now' },
  ];
  return steps.map((step, index) => {
    const state = index < stage ? 'done' : index === stage ? 'current' : 'upcoming';
    const caption = state === 'done' ? step.doneAt || 'Done' : state === 'current' ? step.current : 'Not yet';
    return { key: step.key, label: step.label, state, caption };
  });
}

/** The words at the top of the tracking screen: { title, headline, subtitle }. */
export function getStatusCopy(order) {
  switch (order.status) {
    case ORDER_STATUS.PENDING:
      return { title: 'Order received', headline: "We've got your order.", subtitle: 'Waiting for the cafe to accept your order.' };
    case ORDER_STATUS.ACCEPTED:
    case ORDER_STATUS.PREPARING:
      return { title: 'Preparing', headline: 'Good things are mixing.', subtitle: 'Your cafe order is being prepared.' };
    case ORDER_STATUS.READY:
      return { title: 'Ready', headline: 'Ready for you!', subtitle: 'Come to the FitPod Cafe counter to collect your order.' };
    case ORDER_STATUS.COMPLETED:
      return { title: 'Collected', headline: 'Enjoy your fuel.', subtitle: 'Thanks for ordering with FitPod Cafe.' };
    case ORDER_STATUS.REJECTED:
      return {
        title: 'Not accepted',
        headline: "Sorry, we can't make this one.",
        subtitle: order.rejectionReason ? `Reason: ${order.rejectionReason}` : 'The cafe could not accept your order.',
      };
    default:
      return { title: 'Cancelled', headline: 'Order cancelled.', subtitle: 'This order was cancelled.' };
  }
}

/** The pill next to the status title, for example "PAID · Rs. 2,200" (null if nothing to show). */
export function getPaymentBadge(order, formatPrice) {
  const amount = formatPrice(order.total);
  if (order.paymentStatus === PAYMENT_STATUS.PAID) return `PAID · ${amount}`;
  if (order.paymentStatus === PAYMENT_STATUS.REFUNDED) return `REFUNDED · ${amount}`;
  if (order.paymentStatus === PAYMENT_STATUS.PAY_AT_COUNTER) return `PAY AT COUNTER · ${amount}`;
  return null;
}

/** The label of the total row in "Your order". */
export function getTotalLabel(order) {
  if (order.paymentStatus === PAYMENT_STATUS.PAID) return 'Total paid';
  if (order.paymentStatus === PAYMENT_STATUS.REFUNDED) return 'Refunded';
  return 'Total to pay at the counter';
}

/** The two lines of the pickup card: { title, detail }. */
export function getPickupCard(order, now = new Date()) {
  const full = formatFullDate(order.pickupAt);
  if (order.status === ORDER_STATUS.READY) {
    return { title: `Pickup · ${formatPickupSentence(order.pickupAt, now)}`, detail: `${full} · FitPod Cafe counter. Your order is ready, come and collect it.` };
  }
  return {
    title: `Pickup · ${formatPickupSentence(order.pickupAt, now)}`,
    detail: `${full} · FitPod Cafe counter. Wait for Ready before collecting your order.`,
  };
}

/** Short status words for the "My orders" list (and their colours). */
export const ORDER_STATUS_PILLS = {
  [ORDER_STATUS.PENDING]: { label: 'Received', color: '#FFDE59' },
  [ORDER_STATUS.ACCEPTED]: { label: 'Preparing', color: '#FF9F43' },
  [ORDER_STATUS.PREPARING]: { label: 'Preparing', color: '#FF9F43' },
  [ORDER_STATUS.READY]: { label: 'Ready', color: '#B6FF00' },
  [ORDER_STATUS.COMPLETED]: { label: 'Collected', color: '#A0A0A0' },
  [ORDER_STATUS.REJECTED]: { label: 'Not accepted', color: '#FF6B6B' },
  [ORDER_STATUS.CANCELLED]: { label: 'Cancelled', color: '#FF6B6B' },
};
