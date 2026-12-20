const assert = require('node:assert/strict');
const test = require('node:test');
const { identifyFunding, cancelPaidBooking, getPaidCancellationPreview } = require('../src/modules/booking/services/paidBookingCancellationService');
const routes = require('../src/modules/booking/routes/bookingRoutes');
const customerAuth = require('../src/modules/customer-identity/middleware/requireCustomerAuth');
const { createSandboxApp } = require('./twoRoundSandbox');

const booking = { booking_type: 'SOLO', customer_id: 'owner', total_amount: '100.01' };
const walletPayment = (p = {}) => ({
  id: 'wallet-payment', customer_id: 'owner', amount: '100.01', payment_gateway: 'WALLET',
  status: 'SUCCESS', paid_at: new Date(), debit_count: 1, ...p,
});
const payHerePayment = (p = {}) => ({
  id: 'payhere-payment', customer_id: 'owner', amount: '100.01', payment_gateway: 'PAYHERE',
  status: 'SUCCESS', paid_at: new Date(), gateway_transaction_id: 'receipt', confirmed_with_pass: true, ...p,
});

test('uses original successful payment amounts and payer profile IDs', () => {
  const entries = identifyFunding({ ...booking, booking_type: 'SHARED' }, [
    walletPayment({ amount: '72.63' }),
    walletPayment({ id: 'member-payment', customer_id: 'member', amount: '27.38' }),
  ], ['member', 'owner']);
  assert.deepEqual(entries, [
    { paymentId: 'wallet-payment', customerId: 'owner', amount: '72.63', currency: 'LKR', originalPaymentMethod: 'WALLET' },
    { paymentId: 'member-payment', customerId: 'member', amount: '27.38', currency: 'LKR', originalPaymentMethod: 'WALLET' },
  ]);
});

test('excludes late PayHere receipts and preserves the qualifying successful payment', () => {
  const late = payHerePayment({ id: 'late-payment', confirmed_with_pass: false });
  assert.equal(identifyFunding(booking, [late, walletPayment()], [])[0].paymentId, 'wallet-payment');
  assert.deepEqual(identifyFunding(booking, [late, payHerePayment()], []), [{
    paymentId: 'payhere-payment', customerId: 'owner', amount: '100.01', currency: 'LKR', originalPaymentMethod: 'PAYHERE',
  }]);
  assert.throws(() => identifyFunding(booking, [late], []), { statusCode: 409 });
});

test('rejects ambiguous, unreconciled and incomplete funding', () => {
  for (const payments of [
    [walletPayment({ debit_count: 0 })],
    [walletPayment({ debit_count: 2 })],
    [walletPayment({ amount: '100.00' })],
    [walletPayment({ customer_id: 'someone-else' })],
    [walletPayment({ amount: 'invalid' })],
    [payHerePayment({ gateway_transaction_id: null })],
    [walletPayment(), payHerePayment()],
    [payHerePayment(), payHerePayment({ id: 'duplicate' })],
    [walletPayment(), payHerePayment({ status: 'PENDING' })],
  ]) assert.throws(() => identifyFunding(booking, payments, []), { statusCode: 409 });
  assert.throws(() => identifyFunding({ ...booking, booking_type: 'SHARED' }, [
    walletPayment({ amount: '50.01' }), walletPayment({ id: 'other', amount: '50.00', customer_id: 'different' }),
  ], ['owner', 'member']), { statusCode: 409 });
});

test('the dedicated POST route requires customer authentication and default cancellation is closed', async () => {
  const { route } = routes.stack.find((layer) => layer.route?.path === '/:bookingId/cancel-paid');
  assert.equal(route.methods.post, true);
  assert.equal(route.stack[0].handle, customerAuth);
  await assert.rejects(cancelPaidBooking('invalid', 'user'), { statusCode: 503 });
  await assert.rejects(cancelPaidBooking('invalid', 'user', { mode: 'ISOLATED_DEVELOPMENT' }), { statusCode: 400 });
  assert.equal(await getPaidCancellationPreview('booking', 'owner'), null);
  assert.throws(() => createSandboxApp({}, { paidCancellationDev: true }), /requires a disposable test sandbox/);
});

test('production blocks even an explicitly injected development runtime before touching the database', async () => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const runtime = { mode: 'ISOLATED_DEVELOPMENT', executor: { connect: assert.fail } };
  try {
    await assert.rejects(cancelPaidBooking('booking', 'owner', runtime), { statusCode: 503 });
    assert.equal(await getPaidCancellationPreview('booking', 'owner', runtime), null);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
});
