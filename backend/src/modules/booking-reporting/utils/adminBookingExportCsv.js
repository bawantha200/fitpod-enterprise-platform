const CSV_COLUMNS = [
  'Booking ID', 'Customer name', 'Pod name', 'Booked On (Asia/Colombo)',
  'Session start (Asia/Colombo)', 'Session end (Asia/Colombo)', 'Booking type',
  'Participant count', 'Total amount (LKR)', 'Booking status', 'Payment status', 'Payment method',
];

const bookingTypes = { SOLO: 'Individual', SHARED: 'Group' };
const bookingStatuses = {
  PENDING: 'Pending', CONFIRMED: 'Confirmed', COMPLETED: 'Completed',
  CANCELLED: 'Cancelled', EXPIRED: 'Expired',
};
const paymentStatuses = { PENDING: 'Pending', PARTIAL: 'Partial', COMPLETED: 'Paid', FAILED: 'Failed' };
const paymentMethods = { WALLET: 'FitPod Wallet', PAYHERE: 'PayHere' };

const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
const label = (labels, value) => Object.hasOwn(labels, value) ? labels[value] : '';

function textCell(value) {
  const raw = String(value ?? '');
  // Spreadsheet quoting does not neutralize formulas. Include invisible format characters
  // and the full-width operator variants recognized by some locale configurations.
  const dangerousPrefix = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\s\p{Cc}\p{Cf}]*[\t\r\n]/u;
  return quote(dangerousPrefix.test(raw) ? "'" + raw : raw);
}

function numericCell(value, pattern) {
  const raw = String(value ?? '');
  if (raw && !pattern.test(raw)) throw new Error('Invalid numeric export field.');
  return quote(raw);
}

function createAdminBookingCsv(records) {
  const lines = [CSV_COLUMNS.map(quote).join(',')];
  for (const booking of records) {
    lines.push([
      textCell(booking.id), textCell(booking.customerName), textCell(booking.podName),
      textCell(booking.createdAt), textCell(booking.sessionStart), textCell(booking.sessionEnd),
      textCell(label(bookingTypes, booking.bookingType)),
      numericCell(booking.participantCount, /^\d+$/),
      numericCell(booking.totalAmount, /^\d+\.\d{2}$/),
      textCell(label(bookingStatuses, booking.status)),
      textCell(label(paymentStatuses, booking.paymentStatus)),
      textCell(label(paymentMethods, booking.paymentMethod)),
    ].join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

module.exports = { createAdminBookingCsv };
