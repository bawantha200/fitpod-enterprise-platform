'use strict';

const { randomUUID } = require('node:crypto');
const gateway = require('../../payments');
const requireEmail = require('../../payments/services/requireCanonicalPaymentEmail');
const { payhereOutcome } = require('../../payments/services/paymentLifecycle');

async function canonicalLifecycle(client) {
  const { rows: [schema] } = await client.query("SELECT to_regprocedure('public.cancel_payhere_booking_payment(uuid)') IS NOT NULL AS canonical");
  return schema.canonical;
}

function fail(message, statusCode = 409, cafeCode = 'CHECKOUT_INVALID') {
  throw Object.assign(new Error(message), { statusCode, cafeCode });
}

async function owned(client, id, user) {
  const { rows: [order] } = await client.query(
    `SELECT o.*, u.name, u.email, cp.phone, o.pickup_at <= clock_timestamp() AS expired
       FROM public.cafe_orders o JOIN public.customer_profiles cp ON cp.id=o.customer_id
       JOIN public.users u ON u.id=cp.user_id
      WHERE o.id=$1 AND cp.user_id=$2 AND o.checkout_key IS NOT NULL FOR UPDATE OF o`, [id, user]);
  if (!order) fail('Order not found.', 404);
  const finance = await client.query('SELECT * FROM public.cafe_order_finance WHERE order_id=$1',[id]);
  return Object.assign(order, finance.rows[0]);
}

// Serialize ingredients across different orders and use numeric arithmetic in SQL.
// Items without recipes follow the existing menu availability switch.
async function materials(client, id) {
  const items = await client.query(
    `SELECT i.is_available AND i.deleted_at IS NULL AND c.is_active AS available,
       (SELECT count(*)::int FROM public.order_items WHERE order_id=$1) AS expected
       FROM public.order_items l JOIN public.cafe_items i ON i.id=l.item_id
       JOIN public.cafe_categories c ON c.id=i.category_id
      WHERE l.order_id=$1 ORDER BY i.id FOR SHARE OF i,c`, [id]);
  if (!items.rowCount || items.rowCount !== items.rows[0].expected || items.rows.some(i => !i.available)) return null;
  const result = await client.query(
    `SELECT m.id, needs.qty::text, m.is_active AND needs.qty>0 AND m.current_quantity>=needs.qty AS enough
       FROM public.raw_materials m JOIN (
         SELECT r.raw_material_id, sum(r.quantity_required*l.quantity) AS qty
         FROM public.order_items l JOIN public.recipe_items r ON r.cafe_item_id=l.item_id
         WHERE l.order_id=$1 GROUP BY r.raw_material_id
       ) needs ON needs.raw_material_id=m.id ORDER BY m.id FOR UPDATE OF m`, [id]);
  return result.rows.some(r => !r.enough) ? null : result.rows.map(({id,qty}) => ({id,qty}));
}

async function adjust(client, order, stock, sign) {
  for (const line of stock) {
    const result = await client.query(
      `UPDATE public.raw_materials SET current_quantity=current_quantity+$2::numeric
        WHERE id=$1 AND current_quantity+$2::numeric>=0`, [line.id, sign + line.qty]);
    if (result.rowCount !== 1) fail('Stock changed. Refresh the menu.', 409, 'STOCK_UNAVAILABLE');
    await client.query(
      `INSERT INTO public.inventory_movements
        (legacy_id,material_id,kind,reference,occurred_at,quantity,detail,source_occurred_at,source_schema,source_table,source_timezone)
       SELECT $1,$2,$3,$4,stamp,$5,$6,stamp,'public','cafe_orders','Asia/Colombo'
         FROM (SELECT to_char(now() AT TIME ZONE 'Asia/Colombo','YYYY-MM-DD"T"HH24:MI:SS') AS stamp) t`,
      [randomUUID(), line.id, sign === '-' ? 'order' : 'adjustment', order.payment_reference, sign + line.qty,
        (sign === '-' ? 'Cafe order #' : 'Cafe refund #') + order.order_number]);
  }
}

async function wallet(client, order, credit) {
  const lifecycle = require('../../payments/services/walletLifecycle');
  const gated = !credit && lifecycle.enabled();
  if (gated) await lifecycle.ready(client);
  try {
    const result = await client.query('SELECT public.cafe_wallet_entry($1,$2) AS posted',[order.payment_id,credit]);
    return result.rows[0].posted;
  } catch (error) {
    if (gated && error.code === 'FW001') throw lifecycle.inactive();
    throw error;
  }
}

async function resolve(client, order, state, stock = [], gatewayId = null) {
  // The checked view retains its writable alias across the shared column rename.
  const paid = ['PAID','REFUNDED'].includes(state);
  const storedStatus = paid ? 'SUCCESS' : state === 'CANCELLED' && !await canonicalLifecycle(client) ? 'FAILED' : state;
  const result = await client.query(
    `UPDATE public.cafe_checkout_payments SET status=$2, gateway_transaction_id=$3,
       paid_at=CASE WHEN $4 THEN clock_timestamp() END,
       cafe_cancelled_at=CASE WHEN $5 THEN clock_timestamp() END
     WHERE id=$1 AND status='PENDING'`, [order.payment_id, storedStatus,
      gatewayId, paid, state==='CANCELLED']);
  if (result.rowCount !== 1) fail('Payment state changed.', 409, 'PAYMENT_CHANGED');
  if (state === 'PAID') await adjust(client, order, stock, '-');
  if (state === 'REFUNDED') await wallet(client, order, true);
  await client.query('UPDATE public.cafe_orders SET updated_at=now() WHERE id=$1',[order.id]);
  if (paid) await require('./cafePromotion').finish(client,order.id,state==='PAID');
  return { state };
}

async function rejectPaid(client, order, originalMethod = false) {
  const stock = await client.query(
    `SELECT material_id AS id, abs(quantity)::text AS qty FROM public.inventory_movements
      WHERE kind='order' AND reference=$1 ORDER BY material_id`, [order.payment_reference]);
  await adjust(client, order, stock.rows, '+');
  if (originalMethod) {
    await client.query('INSERT INTO public.cafe_card_refunds(payment_id) VALUES ($1)', [order.payment_id]);
  } else {
    await wallet(client, order, true);
  }
  await require('./cafePromotion').finish(client,order.id,false);
}

async function cancelOrder(client, order, actor, reason = null) {
  await client.query(
    `UPDATE public.cafe_orders SET status='CANCELLED', updated_at=now() WHERE id=$1`, [order.id]);
  await client.query(
    `INSERT INTO public.cafe_order_status_history(order_id,status,changed_by,note) VALUES ($1,'CANCELLED',$2,$3)`,
    [order.id, actor, reason]);
}

const reasons = new Set(['Ordered by mistake', 'Changed my mind', 'Incorrect items selected', 'Pickup time issue', 'Other']);

async function cancelCustomerOrder(client, user, id, body, verified = null) {
  if (!reasons.has(body.reason)) fail('Choose a cancellation reason.', 400);
  // Same lock order as staff transitions and gateway callbacks. The preview is
  // only a precondition. The ledger derives its amount and owner from the payment.
  const order = await owned(client, id, user);
  if (order.order_type !== 'PRE_ORDER' || order.status !== 'PENDING' ||
      !['wallet', 'online'].includes(order.payment_method) ||
      !['PENDING', 'FAILED', 'CANCELLED', 'EXPIRED', 'PAID'].includes(order.payment_status) ||
      order.refunded_at || order.payment_status !== body.paymentStatus ||
      order.payment_reference !== body.paymentReference || order.payment_method !== body.paymentMethod ||
      !(body.total > 0) || Number(order.total_amount) !== body.total) {
    fail('Order changed. Refresh your orders before cancelling.');
  }
  const paid = order.payment_status === 'PAID';
  const inFlight = order.payment_status === 'PENDING' && order.payment_id;
  if (inFlight || (!paid && order.paid_at) || (paid && order.payment_method === 'online' &&
      (!verified || verified !== order.payment_id || !require('../services/cafeCardRefund').enabled()))) {
    fail('Payment needs review.');
  }
  await cancelOrder(client, order, user, body.reason);
  if (paid) await rejectPaid(client, order, order.payment_method === 'online');
  else await require('./cafePromotion').finish(client, id, false);
}

function checkout(config, order, channel, contactPhone) {
  const merchantSecret = channel === 'web' ? config.webMerchantSecret : config.merchantSecret;
  const origin = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  if (!config.merchantId || !merchantSecret || !/^https:\/\/[\w.-]+(:\d+)?$/.test(origin)) {
    fail('PayHere is unavailable.', 503, 'PAYMENT_CONFIG');
  }
  try { requireEmail(order.email); } catch (error) {
    error.cafeCode = 'CONTACT_REQUIRED';
    throw error;
  }
  if (!order.name?.trim()) fail('Complete your name before paying.', 409, 'CONTACT_REQUIRED');
  // Only use a checkout contact when the authenticated profile has no phone.
  // Never persist it or use it as evidence of identity.
  const profilePhone = order.phone?.trim();
  const supplied = typeof contactPhone === 'string' && contactPhone.length <= 24
    ? contactPhone.trim().replace(/[ ()-]/g, '') : '';
  if (!profilePhone && !/^\+?[0-9]{7,15}$/.test(supplied)) {
    fail('Enter a contact phone number for PayHere.', 409, 'PHONE_REQUIRED');
  }
  const orderId = order.payment_reference;
  const amount = gateway.formatAmount(order.total_amount);
  const [firstName, ...rest] = order.name.trim().split(/\s+/);
  return { merchantId: config.merchantId, sandbox: config.sandbox, orderId, amount, currency: 'LKR',
    notifyUrl: origin + '/api/cafe/payhere/notify', items: 'Cafe #' + order.order_number,
    firstName, lastName: rest.join(' ') || firstName, email: order.email, phone: profilePhone || supplied,
    address: 'Colombo', city: 'Colombo', country: 'Sri Lanka',
    hash: gateway.generateCheckoutHash({ merchantId: config.merchantId, merchantSecret, orderId, amount, currency: 'LKR' }) };
}

async function initiate(client, user, id, body) {
  const order = await owned(client, id, user);
  if (order.status !== 'PENDING' || ['PAID','REFUNDED'].includes(order.payment_status)) return { state: order.payment_status };
  // The previous reference is a compare-and-swap token, never a payment claim.
  if (body.previous !== order.payment_reference) {
    return { state: order.payment_status };
  }
  if (body.action === 'cancel') {
    if (order.payment_reference && order.payment_status === 'PENDING') {
      // Stop fulfillment, but only PayHere can establish the financial outcome.
      await cancelOrder(client, order, user);
      return { state: 'PENDING' };
    }
    await require('./cafePromotion').finish(client,id,false);
    await cancelOrder(client, order, user);
    return { state: 'CANCELLED' };
  }
  if (order.payment_reference && order.payment_status === 'PENDING') return { state:'PENDING' };
  if (body.action !== 'pay' || !['web','mobile'].includes(body.channel)) fail('Invalid checkout request.', 400);
  if (order.expired) fail('Choose a future pickup time.', 409, 'PICKUP_EXPIRED');
  if (Number(order.total_amount) <= 0 || !['wallet','online'].includes(order.payment_method)) fail('Invalid checkout.');
  const online = order.payment_method === 'online';
  const config = online ? gateway.getConfig() : null;
  if (online) gateway.requireCheckoutOpen(config);
  const stock = await materials(client, id);
  if (!stock) fail('An item is out of stock. Refresh the menu.', 409, 'STOCK_UNAVAILABLE');
  order.payment_reference = (online ? (body.channel === 'web' ? 'CW-' : 'CM-') : 'CF-') + randomUUID().replaceAll('-', '');
  await require('./cafePromotion').validate(client,id);
  const payment = online ? checkout(config, order, body.channel, body.contactPhone) : null;
  const attempt = await client.query(
    `INSERT INTO public.cafe_checkout_payments(customer_id,cafe_order_id,booking_id,payment_type,
       amount,payment_gateway,merchant_order_id,status,created_at)
     VALUES ($1,$2,NULL,'CAFE_ORDER',$3,$4,$5,'PENDING',clock_timestamp()) RETURNING id`,
    [order.customer_id,id,order.total_amount,online?'PAYHERE':'WALLET',order.payment_reference]);
  order.payment_id = attempt.rows[0].id;
  if (!online) {
    if (!await wallet(client, order, false)) return resolve(client, order, 'FAILED');
    return resolve(client, order, 'PAID', stock);
  }
  return { state:'PENDING', checkout: payment };
}

async function notify(client, body) {
  if (!['order_id','merchant_id','md5sig','status_code','payhere_amount','payhere_currency']
    .every(k => typeof body[k] === 'string') || !/^C[WM]-[a-f0-9]{32}$/.test(body.order_id)
    || !/^\d{1,8}\.\d{2}$/.test(body.payhere_amount) || !gateway.verifyNotification(body) || body.payhere_currency !== 'LKR') fail('Invalid notification.', 400);
  const { rows:[order] } = await client.query(
    `SELECT o.*,o.pickup_at<=clock_timestamp() AS expired FROM public.cafe_orders o
      JOIN public.cafe_checkout_payments p ON p.cafe_order_id=o.id AND p.customer_id=o.customer_id
      WHERE p.merchant_order_id=$1 AND p.payment_gateway='PAYHERE' AND o.checkout_key IS NOT NULL
        AND p.amount=o.total_amount FOR UPDATE OF o`,[body.order_id]);
  if (order) {
    const {rows:[payment]} = await client.query(
      `SELECT id AS payment_id,status AS state,merchant_order_id AS payment_reference,
        amount=$2::numeric AS matches FROM public.cafe_checkout_payments WHERE merchant_order_id=$1`,
      [body.order_id,body.payhere_amount]);
    Object.assign(order,payment);
  }
  if (!order || !order.matches || gateway.formatAmount(order.total_amount) !== body.payhere_amount) {
    fail('Invalid payment amount.', 400);
  }
  const outcome = payhereOutcome(body.status_code);
  if (!outcome || (outcome === 'SUCCESS' && (typeof body.payment_id !== 'string' || !/^[\w-]{1,80}$/.test(body.payment_id)))) {
    fail('Unknown payment outcome.', 400);
  }
  if (outcome === 'CHARGEBACK' || (outcome === 'SUCCESS' && !['PENDING','SUCCESS'].includes(order.state))) {
    if (!await canonicalLifecycle(client)) fail('Manual reconciliation required.');
    const review = outcome === 'CHARGEBACK' ? 'CHARGEBACK' : 'LATE_SUCCESS';
    await client.query("SELECT public.record_payhere_payment_review($1,'CAFE_ORDER',$2,$3)",
      [body.order_id, body.payhere_amount, review]);
    return;
  }
  if (order.state !== 'PENDING') {
    return;
  }
  if (outcome === 'PENDING') return;
  if (outcome === 'CANCELLED' || outcome === 'FAILED') {
    if (order.status === 'CANCELLED') await require('./cafePromotion').finish(client,order.id,false);
    return resolve(client, order, outcome);
  }
  const stock = !order.expired && order.status === 'PENDING' && await materials(client, order.id);
  if (stock) return resolve(client, order, 'PAID', stock, body.payment_id);
  if (order.status !== 'CANCELLED') await cancelOrder(client, order, null);
  await resolve(client, order, 'REFUNDED', [], body.payment_id);
}

module.exports = { initiate, notify, rejectPaid, cancelCustomerOrder };
