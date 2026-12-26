import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { formatCurrency } from '../../utils/cafeFormatters.js';

let vite;
let Summary;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  Summary = (await vite.ssrLoadModule('/src/shared/components/cafe/CafeOrderPromotionSummary.jsx')).default;
});

after(async () => { await vite?.close(); });

test('promotion summary renders backend-provided subtotal, discount, and final total without recalculation', () => {
  const order = {
    total: 2720,
    promotion: {
      promoCode: 'FIT10', orderSubtotal: 3000, eligibleSubtotal: 2800,
      discountAmount: 280, finalTotal: 2720,
    },
  };
  const html = renderToStaticMarkup(React.createElement(Summary, { order }));

  assert.match(html, /Applied promotion/);
  assert.match(html, /FIT10/);
  assert.match(html, /Order subtotal/);
  assert.match(html, /Eligible subtotal/);
  assert.match(html, /Final total/);
  assert.ok(html.includes(formatCurrency(2800)));
  assert.ok(html.includes(formatCurrency(2720)));
  assert.match(html, /2,720/);
});

test('promotion summary is absent when the backend returns no promotion snapshot', () => {
  assert.equal(renderToStaticMarkup(React.createElement(Summary, { order: { total: 1250, promotion: null } })), '');
});
