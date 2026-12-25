import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createRoutesFromElements, matchRoutes } from 'react-router-dom';
import { createServer } from 'vite';
import { adminWorkspaces, commonAdminMenu, findAdminNavItem, resolveAdminWorkspace } from '../src/admin/layout/adminMenu.js';
import { canonicalCafeAdminPath } from '../src/admin/adminCafePaths.js';

let vite;
let routes;
before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  const { getAppRouteElements } = await vite.ssrLoadModule('/src/routing/routeElements.jsx');
  routes = createRoutesFromElements(getAppRouteElements());
});
after(() => vite?.close());

const routeElements = (url) => matchRoutes(routes, url).flatMap(({ route }) => route.element ? [route.element.type.name] : []);

test('Cafe management and Gym bookings share the Admin shell and sidebar destinations', () => {
  const shell = ['AdminSessionProvider', 'RequireAdminSession', 'AdminLayout'];
  for (const [url, pages] of [
    ['/admin', ['AdminWorkspaceEntry']],
    ['/admin/dashboard', ['GymDashboardPage']],
    ['/admin/bookings', ['BookingManagementPage']],
    ['/admin/cafe', ['CafeManagementLayout', 'AdminWorkspaceEntry']],
    ['/admin/cafe/dashboard', ['CafeDashboardPage']],
    ['/admin/cafe/menu', ['CafeManagementLayout', 'AdminMenuPage']],
    ['/admin/cafe/categories', ['CafeManagementLayout', 'AdminCategoriesPage']],
    ['/admin/orders', ['AdminOrdersPage']],
    ['/admin/promotions', ['PromotionManagementPage']],
    ['/admin/reports/cafe', ['AdminReportsPage']],
    ['/admin/inventory', ['ComingSoonPage']],
    ['/admin/website', ['ComingSoonPage']],
    ['/admin/page-settings', ['PageSettingsPage']],
    ['/admin/staff', ['StaffManagementPage']],
    ['/admin/roles', ['RolesPermissionsPage']],
  ]) {
    assert.deepEqual(routeElements(url), [...shell, ...pages], url);
  }
  for (const { path } of [...commonAdminMenu, ...Object.values(adminWorkspaces).flatMap(({ menu }) => menu)]) {
    assert.deepEqual(routeElements(path).slice(0, 3), shell, path);
  }
  assert.equal(commonAdminMenu.some(item => item.path === '/admin/website'), false);
  assert.equal(commonAdminMenu.find(item => item.path === '/admin/page-settings')?.label, 'Page Settings');
  assert.equal(commonAdminMenu.find(item => item.path === '/admin/staff')?.label, 'Staff Management');
  assert.equal(commonAdminMenu.find(item => item.path === '/admin/roles')?.label, 'Roles & Permissions');
});

test('Promotions & Notifications appears once under Café Management and keeps its route', () => {
  const item = { label: 'Promotions & Notifications', path: '/admin/promotions' };
  const cafeEntries = adminWorkspaces.cafe.menu.filter(({ label, path }) => label === item.label || path === item.path);
  const commonEntries = commonAdminMenu.filter(({ label, path }) => label === item.label || path === item.path);

  assert.equal(adminWorkspaces.cafe.label, 'Café');
  assert.equal(cafeEntries.length, 1);
  assert.equal(cafeEntries[0].label, item.label);
  assert.equal(cafeEntries[0].path, item.path);
  assert.equal(commonEntries.length, 0);
  assert.equal(findAdminNavItem(item.path).label, item.label);
  assert.equal(resolveAdminWorkspace(item.path), 'cafe');
});

test('admin navigation derives workspace from deep links and preserves common page history context', () => {
  assert.equal(resolveAdminWorkspace('/admin/users', null, null), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/users', null, 'cafe'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/audit-logs', 'gym', 'cafe'), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/staff', 'cafe', 'gym'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/roles', 'gym', 'cafe'), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/orders', 'gym', 'gym'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/Cafe/Categories/', 'gym'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/bookings', 'cafe', 'cafe'), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/reports', 'cafe'), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/reports/cafe', 'gym'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/inventory'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/users', 'unknown', 'bad-value'), 'gym');
  assert.equal(findAdminNavItem('/admin/bookings', '#booking-calendar-title').label, 'Availability & Schedule');
  assert.equal(findAdminNavItem('/admin/bookings', '#elsewhere').label, 'Booking Management');
});

test('each legacy Cafe Admin route is a guarded redirect outside the staff shell', () => {
  for (const [legacy, canonical] of [
    ['/cafe-portal/admin', '/admin/cafe/menu'],
    ['/cafe-portal/admin/menu', '/admin/cafe/menu'],
    ['/cafe-portal/admin/categories', '/admin/cafe/categories'],
    ['/cafe-portal/admin/orders', '/admin/orders'],
    ['/cafe-portal/admin/reports', '/admin/reports/cafe'],
    ['/cafe-portal/admin/other', undefined],
  ]) {
    assert.deepEqual(routeElements(legacy), ['AdminSessionProvider', 'RequireAdminSession', 'LegacyCafeAdminRedirect'], legacy);
    assert.equal(canonicalCafeAdminPath(legacy), canonical);
  }
});
