/**
 * customerOrder.js  (Model layer)
 * ------------------------------------------------------------------
 * How a cafe order is SHOWN TO THE CUSTOMER (the tracker, the headline,
 * the payment badge, the pickup card). Plain functions, no React. The
 * order itself is defined in common/models/cafeOrder.js and is the same
 * order the cafe staff see in the staff portal.
 * ------------------------------------------------------------------
 */
import { ACTIVE_STATUSES, ORDER_STATUS, PAYMENT_STATUS } from '../../common/models/cafeOrder.js';
import { formatClock, formatFullDate, formatPickupSentence } from '../../common/utils/cafeTime.js';

/** True while the cafe is still working on the order. */
export const isActiveOrder = (order) => ACTIVE_STATUSES.includes(order.status);

/** Customer cancellation stays unavailable until payment/refund coordination is agreed. */
export const canCustomerCancel = () => false;

/** "FC-261127-043": FC, the date as YYMMDD, and the last three digits of the order number. */
export function formatOrderCode(order) {
  const date = new Date(order.createdAt);
  const pad = (number, size = 2) => String(number).padStart(size, '0');
  const yymmdd = `${pad(date.getFullYear() % 100)}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  return `FC-${yymmdd}-${pad(Number(order.orderNumber) % 1000, 3)}`;
}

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

/** The words at the top of the tracking page: { title, headline, subtitle }. */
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
  return null;
}

/** The label of the total row in "Your order". */
export function getTotalLabel(order) {
  if (order.paymentStatus === PAYMENT_STATUS.PAID) return 'Total paid';
  if (order.paymentStatus === PAYMENT_STATUS.REFUNDED) return 'Refunded';
  return 'Total';
}

/** The two lines of the pickup card: { title, detail }. */
export function getPickupCard(order, now = new Date()) {
  const full = formatFullDate(order.pickupAt);
  const title = `Pickup · ${formatPickupSentence(order.pickupAt, now)}`;
  if (order.status === ORDER_STATUS.READY) {
    return { title, detail: `${full} · FitPod Cafe counter. Your order is ready, come and collect it.` };
  }
  return { title, detail: `${full} · FitPod Cafe counter. Wait for Ready before collecting your order.` };
}

/** Short status words for the "My orders" list (and their colours). */
export const ORDER_STATUS_PILLS = {
  [ORDER_STATUS.PENDING]: { label: 'Received', color: '#ffde59' },
  [ORDER_STATUS.ACCEPTED]: { label: 'Preparing', color: '#ff9f43' },
  [ORDER_STATUS.PREPARING]: { label: 'Preparing', color: '#ff9f43' },
  [ORDER_STATUS.READY]: { label: 'Ready', color: '#b6ff00' },
  [ORDER_STATUS.COMPLETED]: { label: 'Collected', color: '#a0a0a0' },
  [ORDER_STATUS.REJECTED]: { label: 'Not accepted', color: '#ff6b6b' },
  [ORDER_STATUS.CANCELLED]: { label: 'Cancelled', color: '#ff6b6b' },
};
