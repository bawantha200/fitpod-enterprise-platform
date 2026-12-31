import { verifiedTopup } from './activity.js';

export const presets = [500, 1000, 2000, 5000, 10000];
export const validAmount = text => /^[1-9]\d{0,6}$/.test(text) && Number(text) <= 1000000;
export const validOrder = id => typeof id === 'string' && /^WB-\d{6}-[A-F0-9]{6}$/.test(id);

export function recovery(saved, search) {
  const params = new URLSearchParams(search);
  const redirect = ['return', 'cancel'].includes(params.get('payment'));
  const candidate = params.get('order_id');
  if (validOrder(saved)) return saved;
  if (redirect && validOrder(candidate)) return candidate;
  return saved || redirect ? 'unknown' : null;
}

// Browser parameters never supply the outcome, amount or gateway destination.
export function checkoutForm(order, amount, origin) {
  const destination = order?.sandbox === true ? 'https://sandbox.payhere.lk/pay/checkout'
    : order?.sandbox === false ? 'https://www.payhere.lk/pay/checkout' : null;
  if (!destination || order.checkoutUrl !== destination || !validOrder(order.orderId)
    || order.currency !== 'LKR' || !validAmount(amount) || order.amount !== Number(amount).toFixed(2)
    || !order.hash || !order.merchantId || !order.notifyUrl) return null;
  const url = result => origin + '/wallet?payment=' + result + '&order_id=' + order.orderId;
  const fields = {
    merchant_id: order.merchantId, order_id: order.orderId, amount: order.amount,
    currency: order.currency, items: order.items, hash: order.hash, notify_url: order.notifyUrl,
    return_url: url('return'), cancel_url: url('cancel'), first_name: order.firstName,
    last_name: order.lastName, email: order.email, phone: order.phone,
    address: order.address, city: order.city, country: order.country,
  };
  if (Object.values(fields).some(value => value != null && !['string', 'number'].includes(typeof value))) return null;
  return { destination, fields };
}

export async function verifyOrder(id, read, signal, wait, now = Date.now) {
  const deadline = now() + 30000;
  for (let attempt = 0; attempt < 20 && now() < deadline && !signal.aborted; attempt++) {
    try {
      const response = await read(id, signal, Math.max(1, Math.min(6000, deadline - now())));
      if (signal.aborted) return null;
      const result = response.data?.success === true && verifiedTopup(response.data.data, id);
      if (!result) return null;
      if (result.status !== 'pending') return result;
    } catch (error) {
      if (signal.aborted || [400, 401, 403, 404].includes(error.response?.status)) return null;
    }
    if (attempt < 19 && now() < deadline) await wait(Math.min(1500, deadline - now()));
  }
  return null;
}
