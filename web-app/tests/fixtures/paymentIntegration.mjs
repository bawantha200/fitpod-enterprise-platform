export const id = '11223344-aaaa-4444-9999-123456789abc';
export const route = '/customer/bookings/' + id;
const epoch = Date.now();
const iso = minutes => new Date(epoch + minutes * 60000).toISOString();
const reference = 'BK-' + id;
const refund = { id: 'refund-fixture', wallet_transaction_id: 'credit-fixture', amount: '2000.00',
  currency: 'LKR', destination: 'FITPOD_WALLET', credited_at: iso(1) };

// Snapshots stand in for authenticated server reads, never for application accounting.
export function records(state) {
  const paid = state !== 'held';
  const cancelled = ['cancelled', 'credited'].includes(state);
  const credited = state === 'credited';
  const booking = {
    id, booking_type: 'SOLO', is_organizer: true, pod_name: 'Colombo Central', pod_location: 'Colombo',
    start_time: iso(120), end_time: iso(180), created_at: iso(-2), server_now: iso(0),
    total_amount: '2000.00', hold_expires_at: paid ? null : iso(5),
    status: cancelled ? 'CANCELLED' : paid ? 'CONFIRMED' : 'PENDING',
    payment_status: paid ? 'COMPLETED' : 'PENDING',
    viewer_payment_status: paid ? 'SUCCESS' : null, payment_method: paid ? 'WALLET' : null,
    payment_date: paid ? iso(0) : null, transaction_id: paid ? reference : null,
    paid_cancellation: state === 'paid' ? { server_now: iso(0), deadline: iso(60),
      refund_processing: 'WALLET_CREDIT_ON_CONFIRM', expected_refund: {
        amount: '2000.00', currency: 'LKR', destination: 'FITPOD_WALLET',
      } } : null,
    paid_refund: credited ? refund : null,
  };
  const transactions = paid ? [{ id: 'debit-fixture', type: 'debit', bookingId: id,
    referenceId: reference, title: 'Pod booking ' + id, status: 'success', createdAt: iso(0),
    amount: 2000, balanceAfter: 3000 }] : [];
  if (credited) transactions.unshift({ id: refund.wallet_transaction_id, type: 'credit', bookingId: null,
    referenceId: id, title: 'Booking cancellation refund', status: 'success', createdAt: iso(1),
    amount: 2000, balanceAfter: 5000 });
  return { booking, transactions, wallet: { balance: paid && !credited ? 3000 : 5000, currency: 'LKR' } };
}

export function groupRecords(done) {
  const viewer = 'aaaaaaaa-aaaa-4444-9999-123456789abc';
  const other = 'bbbbbbbb-aaaa-4444-9999-123456789abc';
  const status = done ? 'PAID' : 'ACCEPTED';
  const participants = [viewer, other].map((customer_id, i) => ({
    customer_id, name: i ? 'Organizer' : 'Viewer', status, invitation_id: customer_id,
    split_amount: i ? '1250.00' : '750.00',
  }));
  const { booking } = records(done ? 'paid' : 'held');
  const order = 'GB-' + id + '-' + viewer;
  const detail = { ...booking, booking_type: 'SHARED', is_organizer: false, paid_cancellation: null,
    viewer_share: '750.00', transaction_id: done ? order : null };
  const group = { ...detail, customer_id: other, organizer_name: 'Organizer', participants,
    groupState: done ? 'COMPLETED' : 'PROCESSING',
    workflow: { protocol_version: 2, phase: done ? 'SETTLED' : 'INVITING', round_number: 2, participants: [] },
    viewer: { customerId: viewer, invitationId: viewer, isOrganizer: false, invitationStatus: status,
      splitAmount: '750.00', actionable: false, deadline: iso(5), walletEligible: true } };
  return { group, booking: detail, wallet: { currency: 'LKR', balance: done ? 4250 : 5000 },
    transactions: done ? [{ id: 'viewer-debit', bookingId: id, type: 'debit', status: 'success',
      title: 'Group booking', amount: 750, balanceAfter: 4250, createdAt: iso(0), referenceId: order }] : [] };
}
