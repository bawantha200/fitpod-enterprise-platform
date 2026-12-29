import { CAFE_ORDER_PATHS } from '../constants/cafeCustomerConfig';

export function openCheckout(payment, id, popup) {
  if (!popup || popup.closed || !/^CW-[a-f0-9]{32}$/.test(payment.orderId)
    || payment.currency !== 'LKR' || typeof payment.sandbox !== 'boolean') throw new Error('Checkout unavailable');
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = payment.sandbox ? 'https://sandbox.payhere.lk/pay/checkout' : 'https://www.payhere.lk/pay/checkout';
  const back = window.location.origin + CAFE_ORDER_PATHS.order(id);
  const fields = {
    merchant_id: payment.merchantId, order_id: payment.orderId, amount: payment.amount,
    currency: payment.currency, items: payment.items, hash: payment.hash, notify_url: payment.notifyUrl,
    return_url: back, cancel_url: back, first_name: payment.firstName, last_name: payment.lastName,
    email: payment.email, phone: payment.phone, address: payment.address, city: payment.city, country: payment.country,
  };
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  // PayHere checks the submitting domain. A form owned by about:blank
  // loses its Referer in Chrome, even when the opener is same-origin.
  const target = 'cafe-' + window.crypto.randomUUID();
  popup.name = target;
  popup.opener = null;
  form.target = target;
  document.body.appendChild(form);
  try { form.submit(); } finally { form.remove(); }
}
