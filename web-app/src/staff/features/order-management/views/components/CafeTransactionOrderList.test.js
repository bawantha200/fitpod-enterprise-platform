import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let CafeTransactionOrderList;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  CafeTransactionOrderList = (await vite.ssrLoadModule('/src/staff/features/order-management/views/components/CafeTransactionOrderList.jsx')).default;
});

after(async () => { await vite?.close(); });

const order = {
  id: 'order-1', orderNumber: '701', customerName: 'Mira', source: 'mobile', createdAt: '2026-12-22T10:00:00.000Z',
  items: [{ menuItemId: 'item-1', name: 'Protein Shake', quantity: 2, unitPrice: 450 }], total: 900, status: 'pending', paymentMethod: 'wallet',
};
const render = (props) => renderToStaticMarkup(React.createElement(CafeTransactionOrderList, {
  available: true, loading: false, error: '', orders: [order], visibleOrders: [order], onRetry() {}, onViewDetails() {}, ...props,
}));

test('renders the loading state with accessible status text', () => {
  const html = render({ loading: true, orders: [], visibleOrders: [] });
  assert.match(html, /role="status"/);
  assert.match(html, /Loading Café orders/);
});

test('renders the empty successful state without fabricating an order row', () => {
  const html = render({ orders: [], visibleOrders: [] });
  assert.match(html, /No Café orders are available/);
  assert.doesNotMatch(html, /#701/);
});

test('renders an error and retry action when no order bucket loaded', () => {
  const html = render({ error: 'Order feed unavailable.', orders: [], visibleOrders: [] });
  assert.match(html, /Order feed unavailable/);
  assert.match(html, /Try again/);
});

test('renders successful order data and labels the selected method as context', () => {
  const html = render({});
  assert.match(html, /#701/);
  assert.match(html, /Mira/);
  assert.match(html, /Protein Shake/);
  assert.match(html, /wallet/);
  assert.match(html, /context only/);
  assert.match(html, />New</);
  assert.doesNotMatch(html, /Paid|Payment successful/);
});

test('keeps usable data and presents retry when one bucket fails', () => {
  const html = render({ error: 'History feed unavailable.' });
  assert.match(html, /Some order records could not be loaded/);
  assert.match(html, /History feed unavailable/);
  assert.match(html, /Retry/);
  assert.match(html, /#701/);
});
