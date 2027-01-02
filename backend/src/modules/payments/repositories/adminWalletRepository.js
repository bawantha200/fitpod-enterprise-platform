'use strict';

const fields = `w.id, w.customer_id AS "customerId", u.name, u.email,
  w.balance, w.created_at AS "createdAt", w.updated_at AS "updatedAt"`;
const owners = `FROM public.wallets w
  JOIN public.customer_profiles cp ON cp.id = w.customer_id
  JOIN public.users u ON u.id = cp.user_id`;

function page(rows, limit) {
  return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].id : null };
}

function adminWalletRepository(pool, lifecycle = false) {
  return {
    async list({ search, cursor, limit, status }) {
      const values = [cursor, search, limit + 1];
      if (status) values.push(status);
      const { rows } = await pool.query(`SELECT ${fields}${lifecycle ? ', w.status' : ''} ${owners}
        WHERE ($1::uuid IS NULL OR w.id > $1)
          AND ($2::text = '' OR strpos(lower(u.name),lower($2)) > 0
            OR strpos(lower(u.email),lower($2)) > 0
            OR w.id::text = lower($2) OR w.customer_id::text = lower($2))
          ${status ? 'AND w.status=$4' : ''}
        ORDER BY w.id LIMIT $3`, values);
      return page(rows, limit);
    },

    async details(id) {
      const { rows } = await pool.query(`SELECT ${fields},
        (SELECT count(*)::text FROM public.wallet_transactions WHERE wallet_id=w.id) AS "transactionCount"
        ${owners} WHERE w.id=$1`, [id]);
      return rows[0];
    },

    async history(id, { cursor, limit }) {
      // One snapshot distinguishes a missing wallet, a foreign cursor and an empty ledger.
      const { rows } = await pool.query(`SELECT anchor.id AS anchor, entry.*
        FROM public.wallets w
        LEFT JOIN public.wallet_transactions anchor ON anchor.wallet_id=w.id AND anchor.id=$2
        LEFT JOIN LATERAL (
          SELECT t.id, t.created_at AS "createdAt", t.amount, t.transaction_type AS type,
            t.reference_id AS "referenceId", p.merchant_order_id AS "paymentReference",
            p.booking_id AS "bookingId", p.cafe_order_id AS "cafeOrderId",
            CASE WHEN t.transaction_type='TOPUP' THEN 'topup'
              WHEN t.transaction_type='CREDIT' THEN
                CASE WHEN p.payment_type='CAFE_ORDER' OR r.wallet_transaction_id IS NOT NULL
                  THEN 'refund' ELSE 'credit' END
              WHEN p.payment_type='BOOKING' THEN 'booking'
              WHEN p.payment_type='CAFE_ORDER' THEN 'cafe' ELSE 'deduction' END AS kind
          FROM public.wallet_transactions t
          LEFT JOIN public.booking_payment_refunds r ON r.wallet_transaction_id=t.id
            AND r.customer_id=w.customer_id AND r.amount=t.amount AND r.booking_id=t.reference_id
            AND t.transaction_type='CREDIT'
          LEFT JOIN public.payments p ON p.id=COALESCE(t.payment_id,r.original_payment_id)
            AND p.customer_id=w.customer_id AND (r.booking_id IS NULL OR p.booking_id=r.booking_id)
          WHERE t.wallet_id=w.id AND ($2::uuid IS NULL OR (t.created_at,t.id)<(anchor.created_at,anchor.id))
          ORDER BY t.created_at DESC,t.id DESC LIMIT $3
        ) entry ON true WHERE w.id=$1 ORDER BY entry."createdAt" DESC,entry.id DESC`,
      [id, cursor, limit + 1]);
      if (!rows.length) return undefined;
      if (cursor && !rows[0].anchor) return null;
      return page(rows.filter(row => row.id).map(({ id, createdAt, amount, type, referenceId,
        paymentReference, bookingId, cafeOrderId, kind }) =>
        ({ id, createdAt, amount, type, referenceId, paymentReference, bookingId, cafeOrderId, kind })), limit);
    },
  };
}

module.exports = { adminWalletRepository };
