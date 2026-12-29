'use strict';

const { getConfig } = require('../../payments');
const pool = require('../repositories/cafePool');
const orders = require('../repositories/cafeOrderRepository');

// Sandbox only until the merchant approves and verifies original-method refunds.
function enabled() {
  return process.env.FITPOD_CAFE_CARD_REFUNDS === 'sandbox' &&
    process.env.PAYHERE_SANDBOX === 'true' && getConfig().sandbox &&
    Boolean(process.env.PAYHERE_APP_ID?.trim() && process.env.PAYHERE_APP_SECRET?.trim());
}

async function installed(db) {
  return (await db.query("SELECT to_regclass('public.cafe_card_refunds') IS NOT NULL AS ready")).rows[0].ready;
}

// Keep the production denylist independent of any future sandbox pool pin.
// Local PostgreSQL fixtures have no Neon branch and must be loopback-only.
async function sandboxDatabase(db) {
  const { rows: [target] } = await db.query(`SELECT
    current_setting('neon.branch_id', true) AS branch,
    inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet) AS local_fixture`);
  if (target.branch == null) return target.local_fixture === true;
  return /^br-[a-z0-9-]+$/.test(target.branch) &&
    target.branch !== 'br-green-sunset-ao1gag58' &&
    target.branch === process.env.FITPOD_CAFE_REFUND_SANDBOX_BRANCH;
}

async function gateway() {
  if (!enabled()) throw new Error('Card refunds unavailable.');
  const request = async (path, options) => {
    const response = await fetch('https://sandbox.payhere.lk/merchant/v1/' + path,
      { ...options, redirect:'error', signal:AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Refund gateway unavailable.');
    return response.json();
  };
  const secret = Buffer.from(process.env.PAYHERE_APP_ID + ':' + process.env.PAYHERE_APP_SECRET).toString('base64');
  const token = await request('oauth/token', { method:'POST', body:'grant_type=client_credentials',
    headers:{ Authorization:'Basic ' + secret, 'Content-Type':'application/x-www-form-urlencoded' } });
  if (!token.access_token) throw new Error('Refund authorization unavailable.');
  const headers = { Authorization:'Bearer ' + token.access_token, 'Content-Type':'application/json' };
  return {
    async lookup(row) {
      const result = await request('payment/search?order_id=' + encodeURIComponent(row.merchant_order_id), { headers });
      if (result.status !== 1 || !Array.isArray(result.data)) return null;
      const matches = result.data.filter(p => p.order_id === row.merchant_order_id &&
        String(p.payment_id) === row.gateway_transaction_id && p.currency === 'LKR' &&
        ['VISA','MASTER','MASTERCARD','AMEX'].includes(p.payment_method?.method) &&
        Number(p.amount) === Number(row.amount) && Number(row.amount) > 0);
      return matches.length === 1 ? matches[0].status : null;
    },
    submit: row => request('payment/refund', { headers, method:'POST',
      body:JSON.stringify({ payment_id:row.gateway_transaction_id, description:'Customer cancelled before acceptance' }) }),
  };
}

const evidence = `SELECT p.id, p.gateway_transaction_id, p.merchant_order_id, p.amount
  FROM public.cafe_checkout_payments p JOIN public.cafe_orders o ON o.id=p.cafe_order_id
  JOIN public.cafe_order_finance f ON f.order_id=o.id AND f.payment_id=p.id
  WHERE f.payment_status='PAID' AND p.payment_gateway='PAYHERE' AND o.payment_method='online'
    AND p.customer_id=o.customer_id AND p.amount=o.total_amount AND p.status='SUCCESS'`;

async function preflight(id, user) {
  if (!enabled() || !await installed(pool) || !await sandboxDatabase(pool)) return null;
  const { rows:[row] } = await pool.query(evidence + ` AND o.id=$1 AND o.status='PENDING'
    AND EXISTS (SELECT FROM public.customer_profiles WHERE id=o.customer_id AND user_id=$2)`, [id,user]);
  if (!row) return null;
  try {
    return await (await gateway()).lookup(row) === 'RECEIVED' ? row.id : null;
  } catch { return null; }
}

async function decorate(rows) {
  const online = rows.filter(r => r.payment_method === 'online' && r.payment_status === 'PAID');
  if (!online.length || !await installed(pool)) return;
  const { rows:states } = await pool.query(`SELECT f.order_id,r.state FROM public.cafe_card_refunds r
    JOIN public.cafe_order_finance f ON f.payment_id=r.payment_id WHERE f.order_id=ANY($1::uuid[])`,
    [online.map(r => r.id)]);
  const available = enabled() && await sandboxDatabase(pool);
  for (const row of online) {
    row.cardRefundStatus = states.find(s => s.order_id === row.id)?.state;
    row.cardCancellationAvailable = available && !row.cardRefundStatus;
  }
}

// One job per invocation. Commit a durable claim BEFORE sending the only POST.
// A crash or timeout after claim permits retrieval only, never a blind re-submit.
async function processNext() {
  if (!enabled() || !await installed(pool) || !await sandboxDatabase(pool)) throw new Error('Card refunds unavailable.');
  const job = await orders.transaction(async db => {
    const { rows:[candidate] } = await db.query(`SELECT payment_id,state FROM public.cafe_card_refunds
      WHERE state IN ('REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING')
        AND (checked_at IS NULL OR checked_at < now()-interval '1 minute')
      ORDER BY checked_at NULLS FIRST,requested_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!candidate) return null;
    const { rows:[row] } = await db.query(evidence + " AND p.id=$1 AND o.status='CANCELLED'", [candidate.payment_id]);
    if (!row) throw new Error('Refund evidence needs review.');
    const {rows:[claim]} = await db.query(`UPDATE public.cafe_card_refunds SET checked_at=clock_timestamp()
      WHERE payment_id=$1 RETURNING checked_at::text AS stamp,state`,[row.id]);
    return { ...row, ...claim, fresh:candidate.state === 'REFUND_REQUESTED' };
  });
  if (!job) return;
  const api = await gateway();
  let state = job.state;
  let number = null;
  let status = await api.lookup(job);
  if (!status) throw new Error('Refund evidence needs review.');
  if (job.fresh && status === 'RECEIVED') {
    // Retrieval is safe to repeat. Persist the one-way submission claim only
    // after verification and reject a worker whose lookup lease was replaced.
    const claim = await pool.query(`UPDATE public.cafe_card_refunds SET state='REFUND_PENDING'
      WHERE payment_id=$1 AND checked_at=$2 AND state='REFUND_REQUESTED'`, [job.id,job.stamp]);
    if (claim.rowCount !== 1) return;
    state = 'REFUND_PENDING';
    const result = await api.submit(job);
    if (result.status === 1 && /^\d+$/.test(String(result.data))) number = String(result.data);
    if ([0,-1].includes(result.status)) state = 'REFUND_FAILED';
    status = await api.lookup(job).catch(() => null);
  }
  if (status === 'REFUNDED') state = 'REFUND_PROCESSED';
  if (status === 'REFUND PROCESSING') state = 'REFUND_PROCESSING';
  if (status === 'REFUND REQUESTED' && state !== 'REFUND_PROCESSING') state = 'REFUND_PENDING';
  await pool.query(`UPDATE public.cafe_card_refunds SET state=$2, refund_number=COALESCE($3,refund_number)
    WHERE payment_id=$1 AND checked_at=$4`,[job.id,state,number,job.stamp]);
}

module.exports = { enabled, preflight, decorate, processNext };
