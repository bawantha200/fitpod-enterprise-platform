import { cents } from './checkout.js';
import { validId } from '../../bookings/models/booking.js';

export const validOrder = id => /^BW-\d{6}-[0-9A-F]{6}$/.test(id);
export const contactValid = phone => !phone || /^\+?\d{7,15}$/.test(phone.replace(/[ ()-]/g, ''));

export function checkoutForm(order, id, amount, origin) {
  if (!validId(id) || order?.bookingId !== id || !validOrder(order.orderId)
    || order.currency !== 'LKR' || cents(order.amount) !== amount || !(amount > 0)
    || typeof order.sandbox !== 'boolean' || !/^https:\/\//.test(order.notifyUrl)
    || !order.phone || !contactValid(order.phone) || !order.email?.includes('@')) throw new Error();
  const back = origin + '/customer/bookings/' + id + '/payment';
  const fields = {
    merchant_id: order.merchantId, order_id: order.orderId, amount: order.amount,
    currency: order.currency, items: order.items, hash: order.hash, notify_url: order.notifyUrl,
    return_url: back, cancel_url: back, first_name: order.firstName, last_name: order.lastName,
    email: order.email, phone: order.phone, address: order.address, city: order.city, country: order.country,
  };
  if (Object.values(fields).some(v => typeof v !== 'string' || !v.trim())) throw new Error();
  return { fields, url: order.sandbox ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout' };
}

export function reconcile(row, id, orderId, booking) {
  if (row?.bookingId !== id || row.orderId !== orderId) return 'pending';
  if (row.status === 'SUCCESS' && row.bookingPaymentStatus === 'COMPLETED'
      && row.bookingStatus === 'CONFIRMED' && booking.state === 'paid') return 'paid';
  if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(row.status) && booking.state !== 'pending') return row.status.toLowerCase();
  return 'pending';
}
