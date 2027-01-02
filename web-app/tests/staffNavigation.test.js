import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canAccessStaffFeature, getStaffNavigation, staffFeatures } from '../src/staff/staffMenu.js';

const catalogue = JSON.parse(readFileSync(new URL('../../backend/database/catalogues/staff-rbac.proposed.json', import.meta.url)));
const proposal = JSON.parse(readFileSync(new URL('../../backend/database/catalogues/staff-rbac.phase-02.proposed.json', import.meta.url)));
const codesFor = group => staffFeatures.filter(item => item.group === group)
  .flatMap(({ permissions }) => [...(permissions.all ?? []), ...(permissions.any ?? [])]);

test('Staff Phase 02 proposal maps every route and keeps the provisional codes and protected classifications', () => {
  const permissions = new Map(proposal.permissions.map(permission => [permission.code, permission]));
  const staffPaths = new Set(staffFeatures.map(({ path }) => path));
  assert.equal(proposal.status, 'proposal_only');
  assert.equal(permissions.size, proposal.permissions.length);
  assert.equal(proposal.route_requirements.length, staffFeatures.length);
  for (const { path, permissions: expected } of staffFeatures) {
    const { all, any } = proposal.route_requirements.find(route => route.path === path);
    assert.deepEqual(all ?? [], expected.all ?? []);
    assert.deepEqual(any ?? [], expected.any ?? []);
    for (const code of [...(all ?? []), ...(any ?? [])]) {
      assert.ok(permissions.get(code).is_operationally_assignable, code);
      assert.ok(permissions.get(code).routes.includes(path), code);
    }
  }
  for (const { code, classification } of catalogue.permissions) {
    assert.ok(permissions.has(code), code);
    if (classification === 'protected_admin') assert.equal(permissions.get(code).classification, classification);
  }
  for (const permission of permissions.values()) {
    assert.match(permission.code, /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
    assert.equal(permission.module, permission.code.split('.')[0]);
    assert.ok(permission.display_name && permission.description && permission.ui_action && permission.backend_operation);
    assert.ok(permission.routes.every(path => staffPaths.has(path) || path.startsWith('/admin/')), permission.code);
    for (const dependency of permission.depends_on) {
      assert.equal(permissions.get(dependency)?.classification, permission.classification, dependency);
    }
    if (permission.classification !== 'operational' || permission.implementation === 'policy_pending') {
      assert.equal(permission.is_operationally_assignable, false);
      assert.deepEqual(permission.default_roles, []);
    }
  }
  for (const action of ['accept', 'reject']) {
    const item = permissions.get(`cafe.orders.${action}`);
    assert.equal(item.classification, 'operational');
    assert.equal(item.grant_policy, 'standard');
    assert.equal(item.is_operationally_assignable, true);
    assert.deepEqual(item.default_roles, ['CAFE_OPERATOR']);
  }
});

test('Staff Phase 02 defaults expose only their own workspace and include all grant prerequisites', () => {
  const roles = new Set(proposal.permissions.flatMap(permission => permission.default_roles));
  assert.deepEqual(roles, new Set(['CAFE_OPERATOR', 'INVENTORY_OPERATOR']));
  for (const [role, group, count, pageCount] of [['CAFE_OPERATOR', 'cafe', 11, 7], ['INVENTORY_OPERATOR', 'inventory', 15, 8]]) {
    const grants = proposal.permissions.filter(permission => permission.default_roles.includes(role));
    const codes = grants.map(permission => permission.code);
    assert.equal(codes.length, count);
    for (const permission of grants) {
      assert.ok(permission.is_operationally_assignable);
      assert.equal(permission.grant_policy, 'standard');
      assert.ok(permission.depends_on.every(code => codes.includes(code)), permission.code);
    }
    assert.deepEqual(getStaffNavigation(codes).map(({ id, features }) => [id, features.length]), [[group, pageCount]]);
  }
});

test('Staff registry contains unique canonical features and only provisional operational permissions', () => {
  const operational = new Set(catalogue.permissions.filter(item => item.is_operationally_assignable).map(item => item.code));
  assert.equal(new Set(staffFeatures.map(item => item.id)).size, 15);
  assert.equal(new Set(staffFeatures.map(item => item.path)).size, 15);
  assert.ok([...codesFor('cafe'), ...codesFor('inventory')].every(code => operational.has(code)));
  assert.ok(staffFeatures.every(item => item.path === '/staff/' + item.group + '/' + item.page));
});

test('Staff navigation hides empty groups for Café-only, Inventory-only, combined, custom, and empty access', () => {
  const groups = permissions => getStaffNavigation(permissions).map(({ id, features }) => [id, features.length]);
  assert.deepEqual(groups(codesFor('cafe')), [['cafe', 7]]);
  assert.deepEqual(groups(codesFor('inventory')), [['inventory', 8]]);
  assert.deepEqual(groups([...codesFor('cafe'), ...codesFor('inventory')]), [['cafe', 7], ['inventory', 8]]);
  assert.deepEqual(groups(['cafe.orders.read', 'inventory.purchases.read']), [['cafe', 3], ['inventory', 1]]);
  assert.deepEqual(groups(['CAFE_STAFF', 'ADMIN']), []);
  assert.deepEqual(groups([]), []);
});

test('Staff POS needs every required permission, including menu and categories', () => {
  const pos = staffFeatures.find(item => item.id === 'cafe-pos');
  assert.equal(canAccessStaffFeature(pos, ['cafe.orders.create_walk_in']), false);
  assert.equal(canAccessStaffFeature(pos, ['cafe.menu.read', 'cafe.categories.read', 'cafe.orders.create_walk_in']), true);
});

test('unified Staff routing binds all canonical feature layouts behind permission checks', () => {
  const routes = readFileSync(new URL('../src/staff/routes.jsx', import.meta.url), 'utf8');
  const views = routes.match(/const views = \{([\s\S]*?)\};/)[1];
  const keys = [...views.matchAll(/'([^']+)':\s*\w+/g)].map(([, id]) => id);
  assert.deepEqual(keys.sort(), staffFeatures.map(({ id }) => id).sort());
  assert.match(routes, /'cafe-menu': StaffMenuPage/);
  assert.match(routes, /<StaffFeatureAccess feature=\{feature\}>\{page\}<\/StaffFeatureAccess>/);
  assert.match(routes, /\/cafe-portal\/staff\/walk-in/);
  assert.doesNotMatch(routes, /CafePlaceholderPage|\/viewmodels\/InventoryProvider['"]/);
  const login = readFileSync(new URL('../src/staff/auth/StaffLoginPage.jsx', import.meta.url), 'utf8');
  const loginControls = readFileSync(new URL('../src/shared/components/PortalLogin.jsx', import.meta.url), 'utf8');
  assert.match(login, /<PortalLoginPassword id="staff-password"/);
  assert.match(loginControls, /autoComplete="current-password"/);
  assert.doesNotMatch(login, /enterPreview|staff-preview-scenario|Preview permissions/);
});
