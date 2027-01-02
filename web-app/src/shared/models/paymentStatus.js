export const paymentStatuses = Object.freeze({
  PENDING: { label: 'Pending', tone: 'amber' },
  SUCCESS: { label: 'Paid', tone: 'lime' },
  FAILED: { label: 'Failed', tone: 'red' },
  CANCELLED: { label: 'Cancelled', tone: 'grey' },
  EXPIRED: { label: 'Expired', tone: 'grey' },
});

export function paymentDisplay(value) {
  const status = typeof value === 'string' ? value.toUpperCase() : '';
  if (status === 'REFUNDED') return { label: 'Refund credited', tone: 'green' };
  if (status === 'PARTIAL') return { label: 'Partially paid', tone: 'yellow' };
  const canonical = status === 'PAID' || status === 'COMPLETED' ? 'SUCCESS' : status;
  return Object.hasOwn(paymentStatuses, canonical) ? paymentStatuses[canonical] : { label: 'Unavailable', tone: 'grey' };
}

export const paymentLabel = value => paymentDisplay(value).label;
