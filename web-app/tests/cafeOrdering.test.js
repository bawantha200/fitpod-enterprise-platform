import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutesFromElements, matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { addToLines, changeLineQuantity } from '../src/customer/features/cafe-storefront/models/cafeCart.js';
import { MAX_QUANTITY_PER_ITEM } from '../src/shared/models/cafeOrderLimits.js';
import { staffFeatures } from '../src/staff/staffMenu.js';

test('cart quantities stay within the order limit and reaching zero removes the line', () => {
  const item = { id: 'smoothie', isAvailable: true, price: 650 };
  const empty = [];
  const full = addToLines(empty, item, MAX_QUANTITY_PER_ITEM + 1);
  assert.deepEqual(empty, []);
  const line = { menuItemId: item.id, name: item.name, unitPrice: item.price, categoryId: undefined,
    emoji: null, imageUrl: null, description: '', sizeMl: undefined };
  assert.deepEqual(full, [{ ...line, quantity: MAX_QUANTITY_PER_ITEM }]);
  assert.equal(changeLineQuantity(full, item.id, 1), full);
  const reduced = changeLineQuantity(full, item.id, -1);
  assert.deepEqual(reduced, [{ ...line, quantity: MAX_QUANTITY_PER_ITEM - 1 }]);
  assert.deepEqual(changeLineQuantity(reduced, item.id, -MAX_QUANTITY_PER_ITEM), []);
});

test('cart blocks unavailable items and invalid quantities', () => {
  const empty = [];
  const unavailable = { id: 'iced-tea', isAvailable: false, price: 500 };
  assert.equal(addToLines(empty, unavailable, 1), empty);
  assert.equal(addToLines(empty, { ...unavailable, isAvailable: true }, 1.5), empty);
  const existing = [{ menuItemId: unavailable.id, quantity: 1 }];
  assert.deepEqual(changeLineQuantity(existing, unavailable.id, -1), []);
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
    'Know what&#x27;s on the shelf.', 'Raw materials', 'Recipes', 'Purchases', 'Stock &amp; movements', 'Wastage', 'Alerts &amp; expiry', 'Inventory Reports',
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
