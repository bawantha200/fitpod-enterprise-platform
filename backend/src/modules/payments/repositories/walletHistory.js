const pool = require('../../../shared/db/db');

function badRequest() {
  throw Object.assign(new Error('Invalid activity filter.'), { statusCode: 400 });
}

function date(value) {
  if (!value) return null;
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10) !== value) badRequest();
  return value;
}

// Page by immutable creation time + identity, including PostgreSQL microseconds.
// An attempt is never a credit. A successful top-up replaces it with a ledger entry.
async function historyPage(userId, query = {}) {
  const size = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const { cursor, from, to, search = '', kind = 'all', method = 'all', status = 'all' } = query;
  if (![cursor,from,to,search,kind,method,status].every(x => x == null || typeof x === 'string') ||
      search.length > 120 || (from && to && from > to)) badRequest();
  let time = null, id = null;
  if (cursor) {
    if (cursor.length > 300) badRequest();
    try { [time,id] = JSON.parse(Buffer.from(cursor,'base64url').toString()); } catch { badRequest(); }
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) ||
        !Number.isFinite(Date.parse(time)) || !/^[a-z0-9-]{1,80}$/.test(id)) badRequest();
  }
  const { rows: [access] } = await pool.query(
    "SELECT has_table_privilege(to_regclass('public.admin_payment_evidence'),'SELECT') AS available, to_regclass('public.payhere_payment_review') IS NOT NULL AS reviews");
  // Do not publish a final payment verdict if a review exists or cannot be checked.
  const held = access.available
    ? 'NOT EXISTS (SELECT FROM public.admin_payment_evidence e WHERE e.payment_id=p.id AND NOT e.late_success AND NOT e.chargeback)'
    : access.reviews ? 'true' : 'false';
  const { rows } = await pool.query(`
    WITH owner AS (SELECT id FROM customer_profiles WHERE user_id=$1),
    activity AS (
      SELECT wt.id::text AS id, wt.created_at AS occurred, wt.created_at AS posted_at, wt.amount,
        wt.transaction_type IN ('TOPUP','CREDIT') AS credit, true AS posted,
        CASE WHEN wt.transaction_type='TOPUP' THEN 'topup'
             WHEN wt.transaction_type='CREDIT' AND (p.payment_type='CAFE_ORDER' OR wt.description='Booking cancellation refund') THEN 'refund'
             WHEN p.payment_type='CAFE_ORDER' THEN 'cafe'
             WHEN p.booking_id IS NOT NULL THEN 'booking' ELSE 'wallet' END AS kind,
        CASE WHEN wt.description='Booking cancellation refund' THEN wt.reference_id ELSE p.booking_id END AS booking,
        CASE WHEN p.payment_type='CAFE_ORDER' THEN wt.reference_id::text END AS cafe,
        COALESCE(p.merchant_order_id, wt.reference_id::text) AS reference,
        p.gateway_transaction_id AS gateway, wt.description AS title,
        CASE WHEN wt.transaction_type='CREDIT' THEN 'WALLET' ELSE COALESCE(p.payment_gateway,'WALLET') END AS method,
        CASE WHEN wt.transaction_type='TOPUP' AND
          (p.id IS NULL OR p.payment_type<>'TOPUP' OR p.status<>'SUCCESS' OR p.paid_at IS NULL
           OR p.gateway_transaction_id IS NULL OR p.amount<>wt.amount OR ${held}
           OR EXISTS (SELECT FROM wallet_transactions other WHERE other.payment_id=p.id AND other.id<>wt.id))
          THEN 'pending' ELSE 'success' END AS status
      FROM wallet_transactions wt JOIN wallets w ON w.id=wt.wallet_id
      JOIN owner ON owner.id=w.customer_id
      LEFT JOIN payments p ON p.id=wt.payment_id AND p.customer_id=owner.id
      UNION ALL
      SELECT (CASE WHEN p.payment_type='TOPUP' OR p.payment_gateway='WALLET' THEN 'attempt-' ELSE 'card-' END)||p.id::text,
        p.created_at, p.paid_at, p.amount, false, false,
        CASE p.payment_type WHEN 'TOPUP' THEN 'topup' WHEN 'BOOKING' THEN 'booking' ELSE 'cafe' END,
        p.booking_id, to_jsonb(p)->>'cafe_order_id', p.merchant_order_id, p.gateway_transaction_id,
        CASE WHEN p.payment_gateway='WALLET' THEN 'Cafe Wallet attempt' WHEN p.payment_type='TOPUP' THEN 'Wallet top-up' WHEN p.payment_type='BOOKING' THEN 'Card payment · Pod booking'
          ELSE 'Card payment · Café order' END, p.payment_gateway,
        CASE WHEN p.payment_type='TOPUP' AND (p.status='SUCCESS' OR ${held}) THEN 'pending'
          WHEN p.status='FAILED' AND coalesce(to_jsonb(p)->>'cancelled_at',
          CASE p.payment_type WHEN 'TOPUP' THEN to_jsonb(p)->>'topup_cancelled_at'
            WHEN 'CAFE_ORDER' THEN to_jsonb(p)->>'cafe_cancelled_at' END) IS NOT NULL
          THEN 'cancelled' ELSE lower(p.status) END
      FROM payments p JOIN owner ON owner.id=p.customer_id
      WHERE (p.payment_type='CAFE_ORDER' AND p.payment_gateway='WALLET' AND p.status <> 'SUCCESS') OR p.payment_gateway='PAYHERE' AND (p.payment_type IN ('BOOKING','CAFE_ORDER')
        OR (p.payment_type='TOPUP' AND NOT EXISTS (
          SELECT FROM wallet_transactions tx JOIN wallets own ON own.id=tx.wallet_id
          WHERE tx.payment_id=p.id AND own.customer_id=owner.id AND tx.transaction_type='TOPUP')))
    )
    SELECT *, to_char(occurred AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS marker
    FROM activity WHERE ($2::timestamptz IS NULL OR (occurred,id)<($2,$3::text))
      AND ($4='all' OR kind=$4 OR ($4='credit' AND credit) OR ($4='debit' AND posted AND NOT credit)
           OR ($4='cafe' AND cafe IS NOT NULL) OR ($4='card' AND NOT posted AND method='PAYHERE'))
      AND ($5='all' OR status=$5 OR ($5='refunded' AND kind='refund'))
      AND ($10='all' OR method=$10)
      AND ($6::date IS NULL OR occurred >= ($6::date::timestamp AT TIME ZONE 'Asia/Colombo'))
      AND ($7::date IS NULL OR occurred < (($7::date+1)::timestamp AT TIME ZONE 'Asia/Colombo'))
      AND strpos(lower(concat_ws(' ',title,id,reference,gateway,booking,cafe)),lower($8))>0
    ORDER BY occurred DESC,id DESC LIMIT $9`,
  [userId,time,id,kind,status,date(from),date(to),search.trim(),size+1,method]);
  const last = rows[size-1];
  return {
    nextCursor: rows.length > size ? Buffer.from(JSON.stringify([last.marker,last.id])).toString('base64url') : null,
    transactions: rows.slice(0,size).map(r => ({
      id:r.id, type:r.posted ? (r.credit ? 'credit' : 'debit') : r.method === 'WALLET' ? 'attempt' : 'card',
      kind:r.kind, posted:r.posted, method:r.method, status:r.status,
      paymentOutcome: require('../services/paymentLifecycle').canonicalStatus(r.status.toUpperCase()),
      title:r.title || 'Wallet transaction', amount:Number(r.amount), referenceId:r.reference,
      paymentReference:r.gateway, bookingId:r.booking, cafeOrderId:r.cafe, createdAt:r.occurred, paidAt:r.posted_at,
    })),
  };
}

module.exports = { historyPage };
