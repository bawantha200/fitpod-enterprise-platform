'use strict';

// Only fixed SQL fragments vary with deployment capabilities. User input is always bound.
const projection = `p.id, p.payment_type AS module, p.payment_gateway AS method,
  p.status, p.amount::text AS amount, p.merchant_order_id AS "orderRef",
  p.gateway_transaction_id AS "gatewayRef", p.created_at AS "createdAt",
  u.name, u.email`;
const source = `FROM public.payments p
  JOIN public.customer_profiles cp ON cp.id=p.customer_id
  JOIN public.users u ON u.id=cp.user_id`;
const modules = "p.payment_type IN ('TOPUP','BOOKING','CAFE_ORDER')";
const details = `p.paid_at AS "paidAt", p.cancelled_at AS "cancelledAt",
  CASE WHEN p.payment_type='BOOKING' THEN p.booking_id
       WHEN p.payment_type='CAFE_ORDER' THEN p.cafe_order_id END AS "relatedId",
  ARRAY(SELECT t.id FROM public.wallet_transactions t
        JOIN public.wallets w ON w.id=t.wallet_id
        WHERE t.payment_id=p.id AND w.customer_id=p.customer_id ORDER BY t.id LIMIT 10) AS ledger,
  (SELECT sum(r.amount)::numeric(16,2)::text FROM public.booking_payment_refunds r
    WHERE p.payment_type='BOOKING' AND r.original_payment_id=p.id
    AND r.customer_id=p.customer_id AND r.booking_id=p.booking_id) AS "bookingRefund"`;

function adminPaymentRepository(pool) {
  async function read(id, params) {
    const { rows: [access] } = await pool.query(
      "SELECT has_table_privilege(to_regclass('public.admin_payment_evidence'),'SELECT') AS available");
    const evidence = access.available ? `e.chargeback, e.late_success AS "lateSuccess",
      e.review_received_at AS "reviewReceivedAt", e.card_refund AS "cardRefund",
      e.refund_checked_at AS "refundCheckedAt", e.cafe_refunded AS "cafeRefunded",
      e.refunded_at AS "refundedAt", e.payment_id IS NOT NULL AS "reviewAvailable"`
      : 'false AS "reviewAvailable"';
    const join = access.available ? 'LEFT JOIN public.admin_payment_evidence e ON e.payment_id=p.id' : '';
    const base = `SELECT ${projection}, ${evidence} ${id ? ', '+details : ''}
      ${source} ${join} WHERE ${modules}`;
    if (id) {
      const { rows } = await pool.query(base+' AND p.id=$1::uuid', [id]);
      const row = rows[0];
      if (row?.module !== 'BOOKING') return row;
      const { rows: [capability] } = await pool.query(
        "SELECT has_table_privilege(to_regclass('public.booking_card_refunds'),'SELECT') AS available");
      if (capability?.available) {
        const { rows: [refund] } = await pool.query(`SELECT amount::text, state AS status,
          'ORIGINAL_PAYMENT_METHOD' AS destination, gateway_refund_reference AS reference,
          review_required AS "reviewRequired", checked_at AS "checkedAt"
          FROM public.booking_card_refunds WHERE payment_id=$1`, [id]);
        if (refund) row.bookingCardRefund = refund;
      }
      return row;
    }
    const { search, module: kind, method, status, from, to, cursor, limit } = params;
    const { rows } = await pool.query(base+`
      AND ($1='' OR strpos(lower(p.id::text),lower($1))>0 OR
        strpos(lower(p.merchant_order_id),lower($1))>0 OR strpos(lower(p.gateway_transaction_id),lower($1))>0
        OR strpos(lower(u.name),lower($1))>0 OR strpos(lower(u.email),lower($1))>0)
      AND ($2::text IS NULL OR p.payment_type=$2)
      AND ($3::text IS NULL OR p.payment_gateway=$3)
      AND ($4::text IS NULL OR p.status=$4)
      AND ($5::date IS NULL OR p.created_at>=($5::date::timestamp AT TIME ZONE 'Asia/Colombo'))
      AND ($6::date IS NULL OR p.created_at<(($6::date+1)::timestamp AT TIME ZONE 'Asia/Colombo'))
      AND ($7::uuid IS NULL OR (p.created_at,p.id) <
        (SELECT c.created_at,c.id FROM public.payments c WHERE c.id=$7::uuid))
      ORDER BY p.created_at DESC,p.id DESC LIMIT $8`,
    [search,kind,method,status,from,to,cursor,limit+1]);
    return { items: rows.slice(0,limit), nextCursor: rows.length>limit ? rows[limit-1].id : null };
  }
  return { list: params => read(null,params), details: id => read(id) };
}

module.exports = { adminPaymentRepository };
