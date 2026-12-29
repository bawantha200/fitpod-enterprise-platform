const money = value => /^\d+(?:\.\d{1,2})?$/.test(String(value)) && Number(value) > 0
  ? Number(value).toFixed(2) : null;

function bookingReceipt(row, id) {
  const group = row?.booking_type === 'SHARED';
  if (!id || row?.id !== id || (!group && (row.booking_type !== 'SOLO' || !row.is_organizer))
      || !['CONFIRMED', 'CANCELLED', 'COMPLETED'].includes(row.status)
      || row.payment_status !== 'COMPLETED' || row.viewer_payment_status !== 'SUCCESS'
      || !['WALLET', 'PAYHERE'].includes(row.payment_method)) return null;
  const amount = money(group ? row.viewer_share : row.total_amount);
  if (!amount) return null;
  const minutes = (Date.parse(row.end_time) - Date.parse(row.start_time)) / 60000;
  const r = row.paid_refund;
  const refund = row.status === 'CANCELLED' && r?.destination === 'FITPOD_WALLET'
    && r.currency === 'LKR' && money(r.amount) === amount && r.id && Number.isFinite(Date.parse(r.credited_at));
  return {
    id, group, amount, pod: row.pod_name, start: row.start_time, end: row.end_time,
    duration: minutes > 0 ? minutes + ' min' : null, paid: row.payment_date,
    method: row.payment_method, reference: row.transaction_id,
    refund: refund ? { reference: r.id, credited: r.credited_at } : null,
  };
}
module.exports = { bookingReceipt };
