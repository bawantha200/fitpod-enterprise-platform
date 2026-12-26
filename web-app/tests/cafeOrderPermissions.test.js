import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { mapCafeOrder } from '../src/shared/services/cafe/cafeOrderApi.js';

test('Staff order cards show each authorized pending decision independently', async t => {
  const vite = await createServer({ configFile: false, mode: 'test', envDir: false,
    esbuild: { jsx: 'automatic' }, server: { middlewareMode: true, hmr: false } });
  t.after(() => vite.close());
  const { default: Card } = await vite.ssrLoadModule('/src/staff/features/order-management/views/components/OrderCard.jsx');
  const order = mapCafeOrder({
    id: 'fixture', orderNumber: '37', source: 'mobile', status: 'pending',
    createdAt: new Date().toISOString(), total: 25, paymentMethod: null,
    items: [{ menuItemId: 'item', name: 'Fixture tea', quantity: 2, unitPrice: 12.5 }],
  });
  const click = () => assert.fail('Rendering must never change order status');
  for (const status of ['pending', 'accepted', 'rejected', 'completed']) {
    for (const onAccept of [undefined, click]) {
      for (const onReject of [undefined, click]) {
        const html = renderToStaticMarkup(createElement(Card, {
          order: { ...order, status }, onAccept, onReject,
        }));
        assert.match(html, /Order #37/);
        assert.match(html, /Fixture tea/);
        assert.equal(html.includes('>Accept<'), status === 'pending' && !!onAccept);
        assert.equal(html.includes('>Reject<'), status === 'pending' && !!onReject);
      }
    }
  }
});
