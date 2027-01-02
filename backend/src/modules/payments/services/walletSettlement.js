'use strict';

const repo = require('../repositories/walletRepository');
const lifecycle = require('./walletLifecycle');
const { getConfig } = require('./payhereService');
const { setTimeout: wait } = require('node:timers/promises');

const reference = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,255}$/.test(value);
const amountMatches = (value, expected) =>
  ['string', 'number'].includes(typeof value) && /^\d{1,12}(?:\.\d{1,2})?$/.test(String(value)) &&
  Number(value) === expected && expected > 0;

// Use merchant-scoped OAuth, never the checkout secret. No provider response enters logs.
async function openMerchantApi({ sandboxOnly = false } = {}) {
  const { PAYHERE_APP_ID: app, PAYHERE_APP_SECRET: secret, PAYHERE_SANDBOX: mode } = process.env;
  if (!app || !secret || !getConfig().merchantId || !['true', 'false'].includes(mode)) return null;
  const sandbox = mode === 'true';
  if (sandboxOnly && !sandbox) return null;
  const base = 'https://' + (sandbox ? 'sandbox' : 'www') + '.payhere.lk/merchant/v1/';
  const signal = AbortSignal.timeout(8000);
  const token = await fetch(base + 'oauth/token', {
    method: 'POST', redirect: 'error', signal, body: 'grant_type=client_credentials',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(app + ':' + secret).toString('base64') },
  });
  if (!token.ok) return null;
  const auth = await token.json();
  if (!auth.access_token || auth.scope !== (sandbox ? 'SANDBOX' : 'LIVE')) return null;
  return async (path, options = {}) => {
    const response = await fetch(base + path, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { ...options.headers, Authorization: 'Bearer ' + auth.access_token },
    });
    return response.ok ? response.json() : null;
  };
}

async function lookup(orderId) {
  const request = await openMerchantApi();
  const result = await request?.('payment/search?order_id=' + encodeURIComponent(orderId));
  return result?.status === 1 && Array.isArray(result.data) && result.data.length === 1
    ? result.data[0] : null;
}

async function reconcile(orderId, notification = null) {
  const expected = await repo.findTopupByOrderId(orderId);
  if (!expected) return 'unknown';
  if (notification) {
    const { payment_id: paymentId, payhere_amount: amount, payhere_currency: currency } = notification;
    const mismatch = !amountMatches(amount, expected.amount) || currency !== 'LKR';
    if (lifecycle.enabled() && (mismatch || !reference(paymentId) || ['failed','cancelled'].includes(expected.status))) {
      await repo.retainCapture({ orderId, paymentId, amount, currency });
      return mismatch ? 'mismatch' : 'review';
    }
    if (mismatch) return 'mismatch';
    if (!reference(paymentId)) return 'conflict';
  }

  // Read before taking any database lock. A single order can have ambiguous gateway results.
  let row;
  try { row = await module.exports.lookup(orderId); } catch { return 'retry'; }
  if (!row) return 'retry';
  const paymentId = String(row.payment_id);
  if (!(typeof row.payment_id === 'string' || Number.isSafeInteger(row.payment_id)) ||
      !reference(paymentId) || row.order_id !== orderId || row.currency !== 'LKR' ||
      !amountMatches(row.amount, expected.amount) ||
      (row.merchant_id != null && String(row.merchant_id) !== String(getConfig().merchantId)) ||
      (notification && notification.payment_id !== paymentId)) return 'conflict';
  if (row.status === 'CHARGEBACKED') return repo.review(expected, 'CHARGEBACK');
  if (row.status !== 'RECEIVED') return 'conflict';
  const result = await repo.markTopupPaid({ orderId, paymentId, expected,
    amount: expected.amount.toFixed(2), currency: 'LKR' });
  if (result.credited || result.duplicate) return 'settled';
  if (result.receiptRetained) return 'review';
  if (result.late) return repo.review(expected, 'LATE_SUCCESS');
  return 'conflict';
}

// Explicit one-order recovery only. Re-read the durable attempt and gateway after restart.
// No historical sweep, checkout creation, automatic scheduler or client-controlled endpoint.
async function recover(orderId) {
  if (!reference(orderId)) return 'unknown';
  for (let i = 0; i < 3; i++) {
    if (i) await wait(250 * 2 ** (i - 1));
    try {
      const result = await reconcile(orderId);
      if (result !== 'retry') return result;
    } catch (error) {
      // PostgreSQL aborted the transaction. Re-read both sides before another claim.
      if (!['40001','40P01'].includes(error.code)) throw error;
    }
  }
  return 'retry';
}

module.exports = { lookup, reconcile, recover, amountMatches, openMerchantApi };
