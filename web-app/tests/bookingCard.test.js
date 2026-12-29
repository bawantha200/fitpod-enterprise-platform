import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutForm, reconcile, contactValid } from '../src/customer/features/payment/models/bookingCard.js';

const id = '11223344-aaaa-4444-9999-123456789abc';
const orderId = 'BW-261227-A1B2C3';
test('only exact verified booking orders settle, never a redirect', () => {
  const paid = { state:'paid' };
  const row = { bookingId:id, orderId, status:'SUCCESS', bookingPaymentStatus:'COMPLETED', bookingStatus:'CONFIRMED' };
  assert.equal(reconcile(row,id,orderId,paid),'paid');
  assert.equal(reconcile(row,id,orderId,{state:'pending'}),'pending');
  assert.equal(reconcile(row,id,'other',paid),'pending');
  assert.equal(reconcile({status:'cancelled'},id,orderId,paid),'pending');
  assert.equal(reconcile({...row,status:'FAILED'},id,orderId,{state:'hold'}),'failed');
});
test('web handoff is amount and channel bound, uses fixed return paths and allowlists fields', () => {
  const order = { bookingId:id, orderId, merchantId:'fixture', hash:'fixture', items:'Session',
    currency:'LKR', amount:'100.01', sandbox:true, notifyUrl:'https://example.invalid/notify',
    phone:'0000000000', email:'test@example.invalid', firstName:'Test', lastName:'Customer',
    address:'Test', city:'Colombo', country:'Sri Lanka', access_passcode:'excluded' };
  const build = o => checkoutForm(o,id,10001,'https://example.invalid');
  const { fields } = build(order);
  assert.equal(fields.return_url, fields.cancel_url);
  assert.ok(!('access_passcode' in fields));
  assert.throws(() => build({...order,amount:'100.00'}));
  assert.throws(() => build({...order,orderId:'BK-261227-A1B2C3'}));
  assert.equal(contactValid('invalid'),false);
});
