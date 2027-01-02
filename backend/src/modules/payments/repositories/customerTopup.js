'use strict';

const pool = require('../../../shared/db/db');
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// This read never calls a provider or changes the settlement state.
async function customerTopup(userId, lookup) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(lookup)) return null;
  const { rows: [access] } = await pool.query(
    "SELECT has_table_privilege(to_regclass('public.admin_payment_evidence'),'SELECT') AS available, to_regclass('public.payhere_payment_review') IS NOT NULL AS reviews");
  const byKey = uuid.test(lookup);
  const { rows } = await pool.query(`
    SELECT p.id,p.merchant_order_id,p.amount,p.status,p.created_at,p.paid_at,p.gateway_transaction_id,
      COALESCE(to_jsonb(p)->>'cancelled_at',to_jsonb(p)->>'topup_cancelled_at') AS cancelled,
      w.balance, linked.entries, linked.transaction_id,
      ${access.available ? 'e.chargeback OR e.late_success' : 'NULL::boolean'} AS review
    FROM public.payments p JOIN public.customer_profiles cp ON cp.id=p.customer_id
    LEFT JOIN public.wallets w ON w.customer_id=p.customer_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS entries, min(t.id::text) FILTER (WHERE t.wallet_id=w.id
        AND t.amount=p.amount AND t.transaction_type='TOPUP') AS transaction_id
      FROM public.wallet_transactions t WHERE t.payment_id=p.id
    ) linked ON true
    ${access.available ? 'LEFT JOIN public.admin_payment_evidence e ON e.payment_id=p.id' : ''}
    WHERE cp.user_id=$1 AND p.payment_type='TOPUP' AND p.payment_gateway='PAYHERE'
      AND ${byKey ? "COALESCE(to_jsonb(p)->>'request_key',to_jsonb(p)->>'topup_request_key')=lower($2)" : 'p.merchant_order_id=$2'}
    LIMIT 2`, [userId,lookup]);
  if (rows.length !== 1) return null;
  const p = rows[0];
  const linked = Number(p.entries) === 1 && Boolean(p.transaction_id);
  const posted = linked && p.status === 'SUCCESS' && p.paid_at && p.gateway_transaction_id;
  const conflict = Number(p.entries) > 0 && !posted;
  let verification = 'pending';
  if (p.review || conflict) verification = 'review';
  else if (access.reviews && p.review == null && p.status !== 'PENDING') verification = 'review';
  else if (posted) verification = 'credited';
  else if (p.status === 'SUCCESS') verification = 'awaiting_credit';
  else if (p.status === 'CANCELLED' || (p.status === 'FAILED' && p.cancelled)) verification = 'cancelled';
  else if (p.status === 'FAILED') verification = 'failed';
  else if (p.status === 'EXPIRED') verification = 'expired';
  else if (p.status !== 'PENDING') verification = 'review';
  const creditConfirmed = verification === 'credited';
  const recordedStatus = p.status === 'FAILED' && p.cancelled ? 'CANCELLED' : p.status;
  return {
    paymentId:p.id, orderId:p.merchant_order_id, paymentReference:p.gateway_transaction_id,
    amount:Number(p.amount), currency:'LKR', method:'PAYHERE',
    status:creditConfirmed ? 'paid' : ['failed','cancelled','expired'].includes(verification) ? verification : 'pending',
    recordedStatus, paymentOutcome:require('../services/paymentLifecycle').canonicalStatus(recordedStatus),
    verification, reviewAvailable:p.review != null, creditConfirmed,
    transactionId:linked ? p.transaction_id : null, createdAt:p.created_at, paidAt:p.paid_at,
    cancelledAt:p.cancelled, newBalance:creditConfirmed && p.balance != null ? Number(p.balance) : null,
  };
}

module.exports = { customerTopup };
