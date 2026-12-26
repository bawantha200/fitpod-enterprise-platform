import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

let vite;
let Page;
let cafeCartStore;
let cafeCheckoutStore;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  Page = (await vite.ssrLoadModule('/src/customer/features/cafe-storefront/views/pages/CafeReviewPaymentPage.jsx')).default;
  ({ cafeCartStore } = await vite.ssrLoadModule('/src/customer/features/cafe-storefront/store/cafeCartStore.js'));
  ({ cafeCheckoutStore } = await vite.ssrLoadModule('/src/customer/features/cafe-storefront/store/cafeCheckoutStore.js'));
});

after(async () => { await vite?.close(); });

beforeEach(() => {
  cafeCartStore.clear();
  cafeCheckoutStore.set({ pickupAt: '2026-12-25T10:00:00.000Z', paymentMethod: 'online', note: '' });
  cafeCartStore.addItem({ id: 'menu-item-1', name: 'Tea', price: 450, categoryId: 'category-1', isAvailable: true });
});

test('customer review exposes an optional promo code and explains backend validation', () => {
  const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(Page)));

  assert.match(html, /Promotion code \(optional\)/);
  assert.match(html, /id="cafe-promo-code"/);
  assert.match(html, /validates the code and calculates any discount/);
  assert.match(html, /Estimated total/);
  assert.match(html, /Payment is handled separately/);
});
