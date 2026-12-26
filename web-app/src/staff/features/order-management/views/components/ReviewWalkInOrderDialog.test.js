import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let Dialog;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  Dialog = (await vite.ssrLoadModule('/src/staff/features/order-management/views/components/ReviewWalkInOrderDialog.jsx')).default;
});

after(async () => { await vite?.close(); });

test('Staff POS review accepts an optional promo code and presents backend validation errors', () => {
  const html = renderToStaticMarkup(React.createElement(Dialog, {
    lines: [{ menuItemId: 'menu-1', name: 'Tea', quantity: 1, lineTotal: 450 }],
    total: 450, customerName: 'Walk-in guest', notes: '', promoCode: 'SAVE10',
    isSubmitting: false, error: 'Promotion is inactive.', onBack() {}, onSubmit() {}, onPromoCodeChange() {},
  }));

  assert.match(html, /Promotion code \(optional\)/);
  assert.match(html, /id="walk-in-promo-code"/);
  assert.match(html, /value="SAVE10"/);
  assert.match(html, /role="alert"/);
  assert.match(html, /Promotion is inactive/);
  assert.match(html, /calculates the final total when the order is submitted/);
  assert.match(html, /Anonymous walk-in orders can use general promotions only/);
});
