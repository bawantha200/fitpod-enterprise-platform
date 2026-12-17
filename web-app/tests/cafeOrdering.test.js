import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoutesFromElements, matchRoutes } from 'react-router-dom';
import { createServer } from 'vite';
import { changeCartQuantity } from '../src/customer/features/cafe-storefront/models/cart.js';
import { MAX_QUANTITY_PER_ITEM } from '../src/shared/models/cafeOrderLimits.js';
import { staffFeatures } from '../src/staff/staffMenu.js';

test('cart quantities stay within the order limit and reaching zero removes the line', () => {
  const item = { id: 'smoothie', isAvailable: true, price: 650 };
  const empty = [];
  const full = changeCartQuantity(empty, item, MAX_QUANTITY_PER_ITEM + 1);
  assert.deepEqual(empty, []);
  assert.deepEqual(full, [{ item, quantity: MAX_QUANTITY_PER_ITEM }]);
  assert.equal(changeCartQuantity(full, item, 1), full);
  const reduced = changeCartQuantity(full, item, -1);
  assert.deepEqual(reduced, [{ item, quantity: MAX_QUANTITY_PER_ITEM - 1 }]);
  assert.deepEqual(changeCartQuantity(reduced, item, -MAX_QUANTITY_PER_ITEM), []);
});

test('cart blocks unavailable items and invalid quantities', () => {
  const empty = [];
  const unavailable = { id: 'iced-tea', isAvailable: false, price: 500 };
  assert.equal(changeCartQuantity(empty, unavailable, 1), empty);
  assert.equal(changeCartQuantity(empty, { ...unavailable, isAvailable: true }, 1.5), empty);
  const existing = [{ item: unavailable, quantity: 1 }];
  assert.deepEqual(changeCartQuantity(existing, unavailable, -1), []);
});

test('the real route table preserves wallet precedence and separates Staff, Admin and Inventory boundaries', async (t) => {
  const vite = await createServer({ envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  t.after(() => vite.close());
  const { getAppRouteElements } = await vite.ssrLoadModule('/src/routing/routeElements.jsx');
  const routes = createRoutesFromElements(getAppRouteElements());
  const elements = (url) => matchRoutes(routes, url).flatMap(({ route }) => route.element ? [route.element.type.name] : []);
  assert.deepEqual(elements('/wallet'), ['CustomerLayout', 'CustomerWebsiteContentBoundary', 'WalletPage']);
  assert.deepEqual(elements('/cafe-order/cart'), ['CustomerLayout', 'CustomerWebsiteContentBoundary', 'CafeCustomerRoutes']);
  assert.deepEqual(elements('/cafe-portal/staff/orders'), ['StaffRedirect']);
  assert.deepEqual(elements('/cafe-portal/admin/menu'), ['AdminSessionProvider', 'RequireAdminSession', 'LegacyCafeAdminRedirect']);
  assert.deepEqual(elements('/admin/bookings'), ['AdminSessionProvider', 'RequireAdminSession', 'AdminLayout', 'BookingManagementPage']);
  assert.deepEqual(elements('/staff/inventory/stock'), ['StaffSessionProvider', 'RequireStaffSession', 'StaffLayout', 'StaffFeatureAccess']);
  assert.equal(matchRoutes(routes, '/staff/inventory/stock').at(-1).route.element.props.children.type.name, 'CafePlaceholderPage');
  assert.equal(matchRoutes(routes, '/staff/cafe/menu').at(-1).route.element.props.children.type.name, 'StaffMenuPage');
  assert.deepEqual(elements('/staff/login'), ['StaffSessionProvider', 'StaffLoginPage']);
  for (const feature of staffFeatures) {
    assert.deepEqual(elements(feature.path).slice(0, 3), ['StaffSessionProvider', 'RequireStaffSession', 'StaffLayout'], feature.path);
    assert.equal(matchRoutes(routes, feature.path).at(-1).route.element.props.feature.id, feature.id);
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
