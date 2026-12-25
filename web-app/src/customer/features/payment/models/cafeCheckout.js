import { validId } from '../../bookings/models/booking.js';

export const orderIdValid = id => typeof id === 'string' && validId(id);
export const paymentPath = id => orderIdValid(id) ? '/customer/cafe/orders/' + id + '/payment' : null;

// A booking always keeps its existing return path. Never accept a destination URL.
export function cafeReturnId(params) {
  const values = params.getAll('cafeOrderId');
  return !params.has('bookingId') && values.length === 1 && orderIdValid(values[0]) ? values[0] : null;
}

export function unchangedOrder(previous, latest) {
  return previous.state === 'ready' && latest.state === 'ready'
    && previous.id === latest.id && previous.version === latest.version
    && previous.amount === latest.amount && previous.balance === latest.balance
    && previous.orderStatus === latest.orderStatus;
}
