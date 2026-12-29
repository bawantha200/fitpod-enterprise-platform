import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutesFromElements, matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { adminWorkspaces, commonAdminMenu, findAdminNavItem, resolveAdminWorkspace } from '../src/admin/layout/adminMenu.js';
import { canonicalCafeAdminPath } from '../src/admin/adminCafePaths.js';

let vite;
let routes;
let Sidebar;
let PromotionManagementPage;
let AdminSessionContext;
let createAdminSession;
before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  const { getAppRouteElements } = await vite.ssrLoadModule('/src/routing/routeElements.jsx');
  ({ Sidebar } = await vite.ssrLoadModule('/src/admin/layout/AdminLayout.jsx'));
  ({ AdminSessionContext } = await vite.ssrLoadModule('/src/admin/auth/adminSessionContext.js'));
  ({ createAdminSession } = await vite.ssrLoadModule('/src/admin/auth/adminSession.js'));
  ({ default: PromotionManagementPage } = await vite.ssrLoadModule(
    '/src/admin/features/promotion-management/views/pages/PromotionManagementPage.jsx'));
  routes = createRoutesFromElements(getAppRouteElements());
});
after(() => vite?.close());

const routeElements = (url) => matchRoutes(routes, url).flatMap(({ route }) => route.element ? [route.element.type.name] : []);

test('System Admin deep links stop at the session boundary before the business layout renders', () => {
  for (const path of ['/admin/roles', '/admin/bookings', '/admin/reports/cafe', '/cafe-portal/admin/menu']) {
    const boundary = matchRoutes(routes, path).find(({ route }) => route.element?.type.name === 'RequireAdminSession');
    const snapshot = { status: 'signed-in', user: { role: 'SYSTEM_ADMIN' } };
    const page = createElement(Route, { path, element: createElement('div', null, 'Business layout') });
    const tree = createElement(MemoryRouter, { initialEntries: [path] },
      createElement(AdminSessionContext.Provider, { value: { snapshot, session: { logout() {} } } },
        createElement(Routes, null, createElement(Route, { element: boundary.route.element }, page))));
    const html = renderToStaticMarkup(tree);
    assert.match(html, /System Admin/);
    assert.match(html, /Sign out/);
    assert.doesNotMatch(html, /Business layout/);
  }
});

test('Cafe management and Gym bookings share the Admin shell and sidebar destinations', () => {
  const shell = ['AdminSessionProvider', 'RequireAdminSession', 'AdminLayout'];
  for (const [url, pages] of [
    ['/admin', ['AdminWorkspaceEntry']],
    ['/admin/dashboard', ['GymDashboardPage']],
    ['/admin/bookings', ['BookingManagementPage']],
    ['/admin/availability', ['LegacyAvailabilityRedirect']],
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
  assert.equal(findAdminNavItem('/admin/availability'), undefined);
  assert.equal(findAdminNavItem('/admin/bookings').label, 'Booking Management');
  assert.equal(findAdminNavItem('/admin/bookings', '#elsewhere').label, 'Booking Management');
});

test('Promotions preserves its URL under Café and Notifications uses the common workspace context', () => {
  for (const path of ['/admin/promotions', '/admin/notifications']) {
    assert.deepEqual(routeElements(path), ['AdminSessionProvider', 'RequireAdminSession', 'AdminLayout', 'PromotionManagementPage']);
  }
  assert.equal(findAdminNavItem('/admin/promotions').label, 'Promotions & Notifications');
  assert.equal(resolveAdminWorkspace('/admin/promotions', 'gym'), 'cafe');
  assert.equal(resolveAdminWorkspace('/admin/notifications', 'gym'), 'gym');
  assert.equal(resolveAdminWorkspace('/admin/notifications', 'cafe'), 'cafe');
  const session = createAdminSession();
  const adminContext = { session, snapshot: session.getSnapshot() };
  const renderWithAdminSession = (page) => renderToStaticMarkup(createElement(
    AdminSessionContext.Provider,
    { value: adminContext },
    page,
  ));
  const promotions = renderWithAdminSession(createElement(PromotionManagementPage));
  const notifications = renderWithAdminSession(createElement(PromotionManagementPage, { notificationsOnly: true }));
  assert.match(promotions, /Create Café promotion/);
  assert.doesNotMatch(promotions, /Announcement composer|Notification history/);
  assert.match(notifications, /Announcement composer/);
  assert.match(notifications, /Demo notification history/);
  assert.doesNotMatch(notifications, /Create promotion|Offers &amp; seasonal campaigns/);
});

test('Common Administration disclosure keeps one scroll region and an accessible collapsed rail', () => {
  for (const collapsed of [false,true]) {
    for (const commonExpanded of [false,true]) {
      const html=renderToStaticMarkup(createElement(MemoryRouter,null,createElement(Sidebar,{
        user:{name:'Admin',role:'ADMIN'},workspace:'cafe',activePath:'/admin/notifications',
        collapsed,commonExpanded,
      })));
      assert.equal((html.match(/admin-sidebar-nav/g) ?? []).length,1);
      const button=html.match(/<h2><button[^>]*aria-controls="([^"]+)"[^>]*>[^]*?Common Administration[^]*?<\/button>/);
      assert.match(button[0],new RegExp(`aria-expanded="${commonExpanded}"`));
      const panel=html.match(new RegExp(`<div id="${button[1]}"[^>]*>`))[0];
      assert.equal(panel.includes('hidden=""'),!commonExpanded);
      assert.match(html,/<a aria-current="page"[^>]*href="\/admin\/notifications"/);
      assert.match(html,/Logout/);
    }
  }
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
