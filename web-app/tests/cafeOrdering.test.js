import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutesFromElements, matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import {
  addToLines,
  calculateCartTotal,
  changeLineQuantity,
  countCartItems,
  removeLine,
} from '../src/customer/features/cafe-storefront/models/cafeCart.js';
import { MAX_QUANTITY_PER_ITEM } from '../src/shared/models/cafeOrderLimits.js';
import { staffFeatures } from '../src/staff/staffMenu.js';

test('cart lines add items, change quantities, and remove a line at zero', () => {
  const item = { id: 'smoothie-uuid', name: 'Smoothie', isAvailable: true, price: 650, categoryId: 'drinks-uuid' };
  const empty = [];
  {
    const full = addToLines(empty, item, MAX_QUANTITY_PER_ITEM + 1);
    assert.deepEqual(empty, []);
    assert.equal(full.length, 1);
    assert.equal(full[0].menuItemId, item.id);
    assert.equal(full[0].unitPrice, item.price);
    assert.equal(full[0].quantity, MAX_QUANTITY_PER_ITEM);
    assert.equal(changeLineQuantity(full, item.id, 1), full);
    const reduced = changeLineQuantity(full, item.id, -1);
    assert.equal(reduced[0].quantity, MAX_QUANTITY_PER_ITEM - 1);
    assert.deepEqual(changeLineQuantity(reduced, item.id, -MAX_QUANTITY_PER_ITEM), []);
  }
  const added = addToLines(empty, item);
  assert.deepEqual(empty, []);
  assert.deepEqual(added, [{
    menuItemId: 'smoothie-uuid', name: 'Smoothie', unitPrice: 650, categoryId: 'drinks-uuid',
    emoji: null, imageUrl: null, description: '', sizeMl: undefined, quantity: 1,
  }]);
  assert.deepEqual(addToLines(added, item, 2).map(({ menuItemId, quantity }) => ({ menuItemId, quantity })), [
    { menuItemId: 'smoothie-uuid', quantity: 3 },
  ]);
  const reduced = changeLineQuantity(added, 'smoothie-uuid', 2);
  assert.equal(reduced[0].quantity, 3);
  assert.deepEqual(changeLineQuantity(reduced, 'smoothie-uuid', -3), []);
  assert.equal(changeLineQuantity(reduced, 'missing-uuid', 1), reduced);
});

test('cart additions reject unavailable and invalid quantities and clamp to the order limit', () => {
  const item = { id: 'tea-uuid', name: 'Tea', isAvailable: true, price: 350 };
  const empty = [];
  assert.equal(addToLines(empty, { ...item, isAvailable: false }), empty);
  assert.equal(addToLines(empty, item, 0), empty);
  assert.equal(addToLines(empty, item, 1.5), empty);
  assert.equal(addToLines(empty, item, MAX_QUANTITY_PER_ITEM + 1)[0].quantity, MAX_QUANTITY_PER_ITEM);
  const one = addToLines(empty, item);
  assert.equal(changeLineQuantity(one, 'tea-uuid', 1.5), one);
  assert.equal(changeLineQuantity(one, 'tea-uuid', -1)[0], undefined);
});

test('cart removal, totals, and item counts handle populated and empty carts', () => {
  const lines = addToLines(addToLines([], { id: 'tea-uuid', name: 'Tea', isAvailable: true, price: 350 }, 2),
    { id: 'coffee-uuid', name: 'Coffee', isAvailable: true, price: 500 });
  assert.equal(calculateCartTotal(lines), 1200);
  assert.equal(countCartItems(lines), 3);
  assert.equal(calculateCartTotal([]), 0);
  assert.equal(countCartItems([]), 0);
  assert.deepEqual(removeLine(lines, 'tea-uuid').map((line) => line.menuItemId), ['coffee-uuid']);
  assert.equal(removeLine(lines, 'missing-uuid'), lines);
});

test('the real route table preserves wallet precedence and separates Staff, Admin and Inventory boundaries', async (t) => {
  const vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  t.after(() => vite.close());
  const { getAppRouteElements } = await vite.ssrLoadModule('/src/routing/routeElements.jsx');
  const routes = createRoutesFromElements(getAppRouteElements());
  const elements = (url) => matchRoutes(routes, url).flatMap(({ route }) => route.element ? [route.element.type.name] : []);
  assert.deepEqual(elements('/wallet'), ['CustomerLayout', 'WalletPage']);
  assert.deepEqual(elements('/customer/bookings'), ['CustomerLayout', 'BookingsPage']);
  assert.deepEqual(elements('/customer/bookings/example'), ['CustomerLayout', 'BookingsPage']);
  assert.deepEqual(elements('/customer/home'), ['CustomerLayout', 'CustomerHome']);
  assert.deepEqual(elements('/'), ['WebsiteLayout', 'CustomerWebsiteContentBoundary', 'HomePage']);
  assert.deepEqual(elements('/cafe-order/cart'), ['WebsiteLayout', 'CustomerWebsiteContentBoundary', 'CafeCustomerRoutes']);
  assert.deepEqual(elements('/cafe-portal/staff/orders'), ['StaffRedirect']);
  assert.deepEqual(elements('/cafe-portal/admin/menu'), ['AdminSessionProvider', 'RequireAdminSession', 'LegacyCafeAdminRedirect']);
  assert.deepEqual(elements('/admin/bookings'), ['AdminSessionProvider', 'RequireAdminSession', 'AdminLayout', 'BookingManagementPage']);
  assert.deepEqual(elements('/staff/inventory/stock'), ['StaffSessionProvider', 'RequireStaffSession', 'StaffLayout', 'StaffFeatureAccess']);
  const stock = matchRoutes(routes, '/staff/inventory/stock').at(-1).route.element.props.children;
  assert.equal(stock.type.name, 'StaffInventoryProvider');
  assert.equal(stock.props.children.type.name, 'StockPage');
  assert.equal(matchRoutes(routes, '/staff/cafe/menu').at(-1).route.element.props.children.type.name, 'StaffMenuPage');
  assert.deepEqual(elements('/staff/login'), ['StaffSessionProvider', 'StaffLoginPage']);
  const headings = [
    'Café Overview', 'Menu &amp; Availability', 'Live Orders', 'Point of Sale (POS)', 'Order History', 'Café Reports',
    'Inventory overview', 'Raw materials', 'Recipes', 'Purchases', 'Stock &amp; movements', 'Wastage', 'Stock alerts', 'Inventory Reports',
  ];
  const sessionProvider = matchRoutes(routes, '/staff/login')[0].route.element;
  for (const feature of staffFeatures) {
    assert.deepEqual(elements(feature.path).slice(0, 3), ['StaffSessionProvider', 'RequireStaffSession', 'StaffLayout'], feature.path);
    const { props } = matchRoutes(routes, feature.path).at(-1).route.element;
    assert.equal(props.feature.id, feature.id);
    // Render the view in isolation with the real provider's initial empty session.
    // Route enforcement is asserted separately above.
    const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [feature.path] },
      createElement(Routes, null, createElement(Route, { element: sessionProvider },
        createElement(Route, { path: feature.path, element: props.children })))));
    assert.ok(markup.includes(headings[staffFeatures.indexOf(feature)]), feature.path);
    assert.doesNotMatch(markup, /This feature is currently unavailable\.|demo/i, feature.path);
  }
  for (const url of ['/staff/inventory/profit', '/staff/inventory/expenses']) {
    assert.deepEqual(elements(url), ['StaffSessionProvider', 'RequireStaffSession', 'StaffLayout', 'StaffUnavailable'], url);
  }
  for (const [url, to] of [
    ['/cafe-portal/staff/orders', '/staff/cafe/orders'],
    ['/cafe-portal/staff/walk-in', '/staff/cafe/pos'],
    ['/cafe-portal/staff/history', '/staff/cafe/history'],
    ['/staff/cafe/walk-in', '/staff/cafe/pos'],
    ['/staff/inventory', '/staff/inventory/overview'],
  ]) {
    assert.equal(matchRoutes(routes, url).at(-1).route.element.props.to, to, url);
  }
});
