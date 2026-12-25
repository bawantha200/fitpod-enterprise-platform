import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let DetailsPanel;
let printCafeOrderReceipt;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  const loaded = await vite.ssrLoadModule('/src/staff/features/order-management/views/components/CafeTransactionDetailsPanel.jsx');
  DetailsPanel = loaded.default;
  ({ printCafeOrderReceipt } = await vite.ssrLoadModule('/src/staff/features/order-management/utils/printCafeOrderReceipt.js'));
});

after(async () => { await vite?.close(); });

const order = {
  id: 'order-1', orderNumber: '701', customerName: 'Mira', source: 'mobile', createdAt: '2026-12-22T10:00:00.000Z',
  status: 'accepted', paymentMethod: 'wallet',
  items: [
    { menuItemId: 'item-1', name: 'Protein Shake', quantity: 2, unitPrice: 450 },
    { menuItemId: 'item-2', name: 'Energy Bar', quantity: 1, unitPrice: 250 },
  ],
  total: 1150, notes: 'No ice', statusHistory: [],
};
const render = (props) => renderToStaticMarkup(React.createElement(DetailsPanel, { onClose() {}, onRetry() {}, ...props }));

test('order detail loading and error states have accessible feedback and retry', () => {
  assert.match(render({ order: null, isLoading: true }), /role="status"/);
  assert.match(render({ order: null, isLoading: true }), /Loading order details/);
  const error = render({ order: null, isLoading: false, error: 'Order detail unavailable.' });
  assert.match(error, /role="alert"/);
  assert.match(error, /Try again/);
});

test('order detail and printable receipt use order lines, backend total and distinct order/payment wording', () => {
  const html = render({ order, isLoading: false, error: '' });
  assert.match(html, /Order #701/);
  assert.match(html, /Mira/);
  assert.match(html, /2 × Protein Shake/);
  assert.match(html, /1 × Energy Bar/);
  assert.match(html, /Items subtotal/);
  assert.match(html, /Order total \(backend\)/);
  assert.match(html, /Accepted/);
  assert.match(html, /Selected payment method:/);
  assert.match(html, /does not confirm payment/);
  assert.match(html, /not a payment receipt/);
  assert.match(html, /Print order receipt/);
  assert.doesNotMatch(html, /Payment status:|Payment successful|Refunded/);
});

test('receipt print action invokes the browser print function through its injected seam', () => {
  let printed = 0;
  printCafeOrderReceipt(() => { printed += 1; });
  assert.equal(printed, 1);
});
