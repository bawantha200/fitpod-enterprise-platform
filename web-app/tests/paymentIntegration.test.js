import test from 'node:test';
import assert from 'node:assert/strict';
import { id, records, groupRecords } from './fixtures/paymentIntegration.mjs';
import { historyCounts } from '../src/customer/features/bookings/models/bookingHistory.js';
import { cancellation, validReceipt, paymentLabel } from '../src/customer/features/bookings/models/booking.js';
import { confirmationState } from '../src/customer/features/bookings/models/confirmation.js';
import { phase, settled } from '../src/customer/features/group-booking/models/group.js';
import { activity, walletBalance } from '../src/customer/features/wallet/models/activity.js';
import { receiptBooking, matchReceipt } from '../src/customer/features/payment/models/receipt.js';

const receipt = data => matchReceipt(receiptBooking(data.booking, id), data.transactions);

test('one verified payment agrees across booking summaries, confirmation, Wallet and receipt', () => {
  const before = records('held'), after = records('paid');
  const now = Date.parse(before.booking.server_now);
  assert.equal(historyCounts([before.booking], now).upcoming, 0);
  assert.equal(confirmationState(before.booking, id), 'unpaid');
  assert.equal(receipt(before), null);
  assert.equal(historyCounts([after.booking], now).upcoming, 1);
  assert.equal(paymentLabel(after.booking.payment_status), 'Paid');
  assert.equal(confirmationState(after.booking, id), 'confirmed');
  const [debit] = activity(after.transactions);
  assert.equal(debit.type, 'debit');
  assert.equal(debit.balanceAfter, walletBalance(after.wallet));
  assert.equal(walletBalance(before.wallet) - walletBalance(after.wallet), debit.amount);
  assert.equal(receipt(after).amount, debit.amount * 100);
  assert.equal(receipt(after).reference, debit.referenceId);
});

test('an offer or cancelled status alone never confirms a credit', () => {
  const paid = records('paid');
  assert.ok(cancellation(paid.booking, paid.booking, 0).paid);
  for (const state of ['paid', 'cancelled']) {
    const current = records(state);
    assert.equal(receipt(current).refund, null);
    assert.equal(walletBalance(current.wallet), 3000);
    assert.equal(activity(current.transactions).some(item => item.refund), false);
  }
  const [credit] = records('credited').transactions;
  for (const invalid of [{ status: 'pending' }, { status: 'failed' }, { status: null },
    { amount: 0 }, { type: 'debit' }, { createdAt: null }, { referenceId: '' }]) {
    assert.deepEqual(activity([{ ...credit, ...invalid }]), []);
  }
});

test('confirmed refund links original debit, credit, booking details and viewer receipt', () => {
  const current = records('credited');
  const [credit, debit] = activity(current.transactions);
  assert.ok(validReceipt(current.booking.paid_refund));
  assert.equal(credit.id, current.booking.paid_refund.wallet_transaction_id);
  assert.equal(credit.referenceId, current.booking.id);
  assert.equal(credit.balanceAfter, walletBalance(current.wallet));
  assert.equal(credit.amount, debit.amount);
  assert.equal(receipt(current).refund.amount, credit.amount * 100);
  assert.equal(receipt(current).refund.reference, current.booking.paid_refund.id);
});

test('processing and partial group evidence do not authorize a paid confirmation', () => {
  const before = groupRecords(false), after = groupRecords(true);
  assert.equal(phase(before.group, 0), 'Settlement pending');
  assert.equal(receipt(before), null);
  for (const change of [{ workflow: before.group.workflow }, { payment_status: 'PENDING' },
    { status: 'PENDING' }, { participants: before.group.participants }]) {
    const group = { ...after.group, ...change };
    assert.equal(settled(group), false);
    assert.equal(confirmationState(after.booking, id, 0, group), 'unconfirmed');
  }
  assert.equal(confirmationState(after.booking, id, 0, after.group), 'confirmed');
  assert.equal(receipt(after).amount, 75000);
  assert.equal(walletBalance(before.wallet) - walletBalance(after.wallet), 750);
  assert.equal(activity(after.transactions).length, 1);
});
