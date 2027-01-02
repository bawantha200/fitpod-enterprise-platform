import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let Dialog;
let WalkInRecovery;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  Dialog = (await vite.ssrLoadModule('/src/staff/features/order-management/views/components/ReviewWalkInOrderDialog.jsx')).default;
  ({ WalkInRecovery } = await vite.ssrLoadModule('/src/staff/features/order-management/views/pages/StaffWalkInOrderPage.jsx'));
});

after(async () => { await vite?.close(); });

for (const canReadOrders of [true, false]) {
  test(`retained POS cart is read-only with permitted navigation (read=${canReadOrders})`, () => {
    const vm = {
      recovery: 'retained', canReadOrders, customerName: 'Guest', notes: 'No sugar', promoCode: 'SAVE',
      orderLines: [{ menuItemId: 'tea', name: 'Tea', quantity: 2 }], submitOrder: () => assert.fail('Unexpected POST'),
    };
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(WalkInRecovery, { vm })));
    assert.ok(html.includes('Another submission was processed while this cart was open. This cart has been retained for review. Please check Live Orders or contact your supervisor before starting a new order.'));
    for (const detail of ['Guest', '2 × Tea', 'No sugar', 'SAVE']) assert.ok(html.includes(detail));
    assert.doesNotMatch(html, /<button|<form|<input|<textarea|Order created/i);
    if (canReadOrders) assert.ok(html.includes('href="/staff/cafe/orders"'));
    else {
      assert.doesNotMatch(html, /href=/);
      assert.match(html, /Ask your supervisor/);
    }
  });

  test(`unresolved POS shows only permitted recovery guidance (read=${canReadOrders})`, () => {
    const vm = { recovery: 'unresolved', canReadOrders, orderLines: [], submitOrder: () => assert.fail('Unexpected POST') };
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(WalkInRecovery, { vm })));
    assert.match(html, /This order may already have been created\. Please check Live Orders or contact your supervisor before submitting again\./);
    assert.doesNotMatch(html, /<button|<form|Retry|Submit order/);
    if (canReadOrders) assert.match(html, /href="\/staff\/cafe\/orders"/);
    else {
      assert.doesNotMatch(html, /href=/);
      assert.match(html, /Ask your supervisor/);
    }
  });
}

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
