'use strict';

const destination = 'ORIGINAL_PAYMENT_METHOD';
const projection = `r.payment_id AS id, r.amount::text, 'LKR' AS currency,
  'ORIGINAL_PAYMENT_METHOD' AS destination, r.state AS status, r.requested_at,
  CASE WHEN r.state='REFUND_PROCESSED' THEN r.checked_at END AS refunded_at`;

async function available(db, write = false) {
  const { rows: [row] } = await db.query(`SELECT
    has_table_privilege(to_regclass('public.booking_card_refunds'), 'SELECT')
    AND (NOT $1 OR (has_column_privilege(to_regclass('public.booking_card_refunds'), 'payment_id', 'INSERT')
      AND has_column_privilege(to_regclass('public.booking_card_refunds'), 'amount', 'INSERT'))) AS ready`, [write]);
  return row?.ready === true;
}

async function read(db, bookingId, customerId) {
  if (!await available(db)) return null;
  const { rows } = await db.query(`SELECT ${projection}
    FROM public.booking_card_refunds r JOIN public.payments p ON p.id=r.payment_id
    JOIN public.bookings b ON b.id=p.booking_id AND p.customer_id=b.customer_id
    WHERE p.booking_id=$1 AND p.customer_id=$2 AND b.status='CANCELLED'
      AND p.payment_type='BOOKING' AND p.payment_gateway='PAYHERE'`, [bookingId, customerId]);
  if (rows.length > 1) throw Object.assign(new Error('Booking refund records could not be verified.'), { statusCode: 409 });
  return rows[0] ?? null;
}

async function request(db, bookingId, funding) {
  await db.query('INSERT INTO public.booking_card_refunds (payment_id, amount) VALUES ($1, $2)',
    [funding.paymentId, funding.amount]);
  return read(db, bookingId, funding.customerId);
}

module.exports = { available, read, request, destination };
