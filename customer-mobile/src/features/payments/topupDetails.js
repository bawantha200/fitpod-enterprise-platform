import AsyncStorage from '@react-native-async-storage/async-storage';
import { USER_KEY } from '../../config/api';
import { paymentRequest } from './paymentRequest';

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

// Only projected receipt fields reach React state. A newer read or blur supersedes this read.
export function detailReader(publish) {
  let generation = 0;
  const owner = async () => JSON.parse(await AsyncStorage.getItem(USER_KEY))?.id;
  return {
    clear() { generation++; publish(null); },
    async refresh(orderId) {
      const request = ++generation;
      publish(null);
      try {
        const user = await owner();
        if (!user || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId || '')) throw Error();
        const row = await paymentRequest('/wallet/topups/'+orderId,{timeout:8000});
        const fields = topupFields(row,orderId);
        if (!fields) throw Error();
        if (user !== await owner() || request !== generation) return;
        const receipt = row.status==='paid' && row.verification==='credited' && row.creditConfirmed===true &&
          ref(row.transactionId)!=='Unavailable' && Number.isFinite(row.amount) && row.amount>0
          ? { orderId,amount:row.amount,paidAt:row.paidAt,paymentReference:ref(row.paymentReference),
            newBalance:Number.isFinite(row.newBalance) ? row.newBalance : null } : null;
        publish({ fields,receipt });
      } catch (error) {
        if (request === generation) publish({ error:error.status===404 ? 'No matching top-up found.' :
          'Could not verify payment. Check your connection or sign in again.' });
      }
    },
  };
}
