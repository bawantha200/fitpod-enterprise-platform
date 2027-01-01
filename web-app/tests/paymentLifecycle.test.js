import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { paymentDisplay } from '../src/shared/models/paymentStatus.js';
import { mapCafeOrder } from '../src/shared/services/cafe/cafeOrderApi.js';

test('Web and Mobile distinguish all payment outcomes and safely handle legacy and unknown values', async () => {
  const source = await readFile(new URL('../../customer-mobile/src/features/payments/paymentStatus.js', import.meta.url));
  const mobile = await import('data:text/javascript;base64,' + source.toString('base64'));
  for (const [status, label] of Object.entries({
    PENDING: 'Pending', SUCCESS: 'Paid', FAILED: 'Failed', CANCELLED: 'Cancelled', EXPIRED: 'Expired',
    PAID: 'Paid', REFUNDED: 'Refund credited', UNKNOWN: 'Unavailable',
  })) {
    assert.equal(paymentDisplay(status).label, label);
    assert.deepEqual(mobile.paymentDisplay(status), paymentDisplay(status));
  }
  assert.equal(paymentDisplay(null).label, 'Unavailable');
});

test('Café fulfillment can read the redacted projection while the customer adapter requires prices', () => {
  const redacted = {
    id: 'order-1', orderNumber: 1, source: 'mobile', status: 'pending', financialDetails: false,
    items: [{ name: 'Coffee', quantity: 1 }],
  };
  const mapped = mapCafeOrder(redacted, true);
  assert.equal(mapped.items[0].name, 'Coffee');
  assert.equal(mapped.total, undefined);
  assert.equal(mapped.items[0].unitPrice, undefined);
  assert.throws(() => mapCafeOrder(redacted), /invalid order/);
});
