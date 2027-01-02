import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutesFromElements, matchRoutes, MemoryRouter, Routes } from 'react-router-dom';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { changePodMaintenance, readMonitoringResource } from '../src/admin/features/dashboard/viewmodels/adminMonitoring.js';

const grants = JSON.parse(readFileSync(new URL('../../backend/database/catalogues/admin-rbac.phase-02.json', import.meta.url)));
import { adminWorkspaces, commonAdminMenu, findAdminNavItem, resolveAdminWorkspace } from '../src/admin/layout/adminMenu.js';
import { canonicalCafeAdminPath } from '../src/admin/adminCafePaths.js';

let vite;
let routes;
let getAdminRoutes;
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
  ({ getAdminRoutes } = await vite.ssrLoadModule('/src/admin/routes.jsx'));
  routes = createRoutesFromElements(getAppRouteElements());
});
after(() => vite?.close());

const routeElements = (url) => matchRoutes(routes, url).flatMap(({ route }) => route.element ? [route.element.type.name] : []);

function renderAdmin(path, role, permissions = grants[role], status = 'signed-in') {
  const snapshot = { status, user: { id: 'fixture', name: 'Admin Fixture', role, permissions } };
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] },
    createElement(AdminSessionContext.Provider, { value: { snapshot, session: {
      logout() {}, request() { throw new Error('Requests cannot run during server rendering'); },
    } } }, createElement(Routes, null, getAdminRoutes()))));
}

test('System Admin gets the shared shell and scoped dashboards in both workspaces', () => {
  for (const status of ['signed-in', 'refreshing', 'expiring']) {
    const gym = renderAdmin('/admin/dashboard', 'SYSTEM_ADMIN', undefined, status);
    assert.match(gym, /Gym operations/);
    assert.match(gym, /Pod status/);
    assert.match(gym, /Service health/);
    assert.doesNotMatch(gym, /Booking Management|Payments|Notifications|Inventory stock/);
    assert.match(gym, /Business workspace/);
    assert.match(gym, /Log Out/);
  }
  const cafe = renderAdmin('/admin/cafe/dashboard', 'SYSTEM_ADMIN');
  assert.match(cafe, /Orders by status/);
  assert.match(cafe, /Inventory stock/);
  assert.doesNotMatch(cafe, /Menu Management|Pod status|Caf.*Reports/);
});

test('System Admin deep links never mount business pages', () => {
  for (const path of ['/admin/roles', '/admin/bookings?view=schedule', '/admin/%62ookings',
    '/admin/reports/cafe', '/admin/cafe/menu', '/admin/payments', '/admin/unknown']) {
    const html = renderAdmin(path, 'SYSTEM_ADMIN');
    assert.match(html, /Access denied/);
    assert.match(html, /Return to workspace dashboard/);
    assert.doesNotMatch(html, /Booking Management|Menu Management|<table/);
  }
  assert.doesNotMatch(renderAdmin('/admin/dashboard', 'SYSTEM_ADMIN', [], 'restoring'), /Gym operations/);
});

test('Administrator Accounts navigation and deep links require the protected role and effective membership grant', () => {
  const base = '/admin/administrator-accounts';
  const detail = base + '/12345678-1234-1234-1234-123456789012';
  for (const path of [base, detail]) {
    const superHtml = renderAdmin(path, 'SUPER_ADMIN');
    assert.match(superHtml, /<h2[^>]*>Administrator Accounts<\/h2>/);
    assert.match(superHtml, /href="\/admin\/administrator-accounts"/);
    assert.doesNotMatch(superHtml, /Create Administrator|Reissue setup link|Suspend account|Reset credentials|Revoke all sessions/);
    for (const [role, permissions] of [
      ['SYSTEM_ADMIN', grants.SUPER_ADMIN],
      ['CAFE_STAFF', grants.SUPER_ADMIN],
      ['CUSTOMER', grants.SUPER_ADMIN],
      ['ADMIN', undefined],
      ['SUPER_ADMIN', grants.SUPER_ADMIN.filter(code => code !== 'admin.admin_membership.manage')],
    ]) {
      const denied = renderAdmin(path, role, permissions);
      assert.match(denied, /Access denied/);
      assert.doesNotMatch(denied, /Administrator directory|Search administrators|Back to administrator accounts|href="\/admin\/administrator-accounts"/);
    }
    assert.doesNotMatch(renderAdmin(path, 'SUPER_ADMIN', [], 'restoring'), /Administrator directory|Search administrators/);
  }
});

test('Administrator password setup is public and does not enter the Admin session layout', () => {
  assert.deepEqual(routeElements('/admin/setup'), ['AdministratorPasswordSetupPage']);
  assert.deepEqual(routeElements('/admin/reset-credential'), ['AdministratorPasswordSetupPage']);
});

test('Administrator Approvals requires the security grant on both directory and detail routes', () => {
  for (const suffix of ['', '/12345678-1234-1234-1234-123456789012']) {
    const path = '/admin/administrator-accounts/approvals' + suffix;
    assert.match(renderAdmin(path, 'SUPER_ADMIN'), /Administrator approvals are unavailable/);
    assert.match(renderAdmin(path, 'SYSTEM_ADMIN', grants.SUPER_ADMIN), /Access denied/);
    assert.match(renderAdmin(path, 'SUPER_ADMIN', grants.SUPER_ADMIN.filter(code => code !== 'admin.security.manage')), /Access denied/);
  }
});

test('Super Admin keeps business navigation and effective grants govern scoped routes and widgets', () => {
  const html = renderAdmin('/admin/dashboard', 'SUPER_ADMIN');
  assert.match(html, /Booking Management/);
  assert.match(html, /Payments/);
  assert.doesNotMatch(html, /Gym operations/);
  const scoped = renderAdmin('/admin/dashboard', 'SYSTEM_ADMIN', ['admin.portal.access', 'admin.system.health']);
  assert.match(scoped, /Service health/);
  assert.doesNotMatch(scoped, /Pod status|Session revocations/);
});

test('monitoring request boundary rejects ungranted reads and sends only the allowed maintenance fields', async () => {
  const user = { role: 'SYSTEM_ADMIN', permissions: ['admin.portal.access', 'admin.pods.monitor'] };
  const calls = [];
  const request = async options => {
    calls.push(options);
    return { data: { success: true, data: [] } };
  };
  const pod = { id: '12345678-1234-1234-1234-123456789012', status: 'AVAILABLE', price: 100 };
  await assert.rejects(readMonitoringResource(request, user, 'gym', 'orders'));
  await assert.rejects(readMonitoringResource(request, user, 'gym', 'bookings'));
  await assert.rejects(changePodMaintenance(request, user, pod));
  assert.equal(calls.length, 0);
  await readMonitoringResource(request, user, 'gym', 'pods');
  await changePodMaintenance(request, { ...user, permissions: [...user.permissions, 'admin.pods.maintenance'] }, pod);
  assert.deepEqual(calls.map(({ path, method, data }) => ({ path, method, data })), [
    { path: '/monitoring/pods', method: undefined, data: undefined },
    { path: '/pods/' + pod.id + '/maintenance', method: 'POST', data: { maintenance: true } },
  ]);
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
      assert.match(html,/Log Out/);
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
