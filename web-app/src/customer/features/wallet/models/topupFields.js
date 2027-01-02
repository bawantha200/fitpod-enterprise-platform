const dates = value => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString('en-GB',{ timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'short' }) : 'Unavailable';
const ref = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,255}$/.test(value) ? value : 'Unavailable';

export function topupFields(row, orderId) {
  if (!row || row.orderId !== orderId || row.method !== 'PAYHERE' || row.currency !== 'LKR') return null;
  const posted = row.status === 'paid' && row.verification === 'credited' && row.creditConfirmed === true &&
    ref(row.transactionId) !== 'Unavailable' && Number.isFinite(row.amount) && row.amount > 0;
  const messages = {
    pending:'Awaiting payment verification', review:'Further verification required',
    awaiting_credit:'Payment recorded · Wallet credit pending', failed:'Payment failed',
    cancelled:'Payment cancelled', reversed:'Payment reversed', refunded:'Payment refunded',
  };
  const status = posted ? 'Wallet credit confirmed' : Object.hasOwn(messages,row.verification)
    ? messages[row.verification] : 'Verification pending';
  return [
    ['Payment status',status], ['Amount',Number.isFinite(row.amount) && row.amount > 0 ? 'LKR '+row.amount.toFixed(2) : 'Unavailable'],
    ...(!posted && ['FAILED','CANCELLED','EXPIRED'].includes(row.recordedStatus)
      ? [['Last recorded outcome',row.recordedStatus]] : []),
    ...(!posted && row.recordedStatus === 'SUCCESS'
      ? [['Settlement','Payment recorded. Check Wallet evidence before retrying.']] : []),
    ['Method','PayHere'], ['Top-up order',ref(orderId)], ['Payment ID',ref(row.paymentId)],
    ['Gateway reference',ref(row.paymentReference)], ['Wallet transaction',ref(row.transactionId)],
    ['Created (Colombo)',dates(row.createdAt)], ['Paid (Colombo)',dates(row.paidAt)],
    ['Cancelled (Colombo)',dates(row.cancelledAt)],
    ...(!row.reviewAvailable ? [['Review information','Unavailable']] : []),
  ];
}
