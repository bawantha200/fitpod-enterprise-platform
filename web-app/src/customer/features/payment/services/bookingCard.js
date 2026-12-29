import api from '../../../../shared/services/api/apiClient';
import { checkoutForm, reconcile, validOrder } from '../models/bookingCard';

const key = id => 'fitpod.booking.card.' + id;
export async function startCard(id, amount, phone) {
  if (sessionStorage.getItem(key(id))) throw new Error();
  const response = await api.post('/bookings/' + id + '/payhere', { channel: 'web', phone }, { timeout: 12000 });
  const order = response.data?.data;
  if (response.data?.success !== true || !validOrder(order?.orderId) || order.bookingId !== id) throw new Error();
  sessionStorage.setItem(key(id), order.orderId);
  const { fields, url } = checkoutForm(order, id, amount, location.origin);
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  try { form.submit(); } finally { form.remove(); }
}

export async function checkCard(id, booking, signal) {
  let orderId;
  try { orderId = sessionStorage.getItem(key(id)); } catch { return null; }
  try {
    if (!validOrder(orderId)) return null;
    const response = await api.get('/bookings/' + id + '/payhere-status', { params: { orderId }, signal, timeout: 10000 });
    const result = reconcile(response.data?.success && response.data.data, id, orderId, booking);
    if (result !== 'pending') sessionStorage.removeItem(key(id));
    return result;
  } catch { return 'pending'; }
}
