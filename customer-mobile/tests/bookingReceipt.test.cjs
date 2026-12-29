const test = require('node:test');
const assert = require('node:assert/strict');
const { bookingReceipt } = require('../src/features/booking/receipt.cjs');
const group = { id:'fixture', booking_type:'SHARED', payment_status:'COMPLETED', status:'CONFIRMED',
  viewer_payment_status:'SUCCESS', payment_method:'WALLET', viewer_share:'50.01', total_amount:'100.01' };
test('receipt requires viewer settlement, excludes credentials and other shares', () => {
  const receipt = bookingReceipt({ ...group, access_passcode:'excluded' }, group.id);
  assert.equal(receipt.amount,'50.01');
  assert.ok(!('access_passcode' in receipt) && !('total_amount' in receipt));
  assert.equal(bookingReceipt({ ...group, viewer_payment_status:'PENDING' },group.id),null);
  assert.equal(bookingReceipt({ ...group, viewer_share:null },group.id),null);
});
test('only matching confirmed Wallet credit is a refund', () => {
  const row = { ...group, status:'CANCELLED', paid_refund: { id:'credit', destination:'FITPOD_WALLET',
    currency:'LKR', credited_at:new Date().toISOString(), amount:'50.01' } };
  assert.equal(bookingReceipt(row,group.id).refund.reference,'credit');
  row.paid_refund.amount = '100.01';
  assert.equal(bookingReceipt(row,group.id).refund,null);
});
