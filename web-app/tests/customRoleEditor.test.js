import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test, { after, before } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { catalogue } = require('../../backend/src/modules/staff/services/staffManagementPolicy');
let vite;
let picker;
let Editor;

before(async () => {
  vite = await createServer({ mode: 'test', envDir: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  const root = '/src/admin/features/staff-management/views/';
  picker = await import('../src/admin/features/staff-management/viewmodels/permissionSelection.js');
  ({ default: Editor } = await vite.ssrLoadModule(root + 'RoleEditorDialog.jsx'));
});
after(() => vite?.close());

test('bulk changes use actual catalogue restrictions and preserve hidden grants', () => {
  const read = catalogue.find(item => item.code === 'cafe.menu.read');
  const write = catalogue.find(item => item.code === 'cafe.menu.set_availability');
  const hidden = catalogue.find(item => item.code === 'inventory.stock.read');
  const locked = { code: 'admin.portal.full_access', classification: 'protected', assignable: true };
  assert.equal(picker.permissionType(read), 'Read');
  assert.equal(picker.permissionType(write), 'Write');
  assert.equal(picker.permissionType(locked), 'Sensitive');
  assert.equal(picker.isAssignable(locked), false);

  const filtered = [read, write, locked];
  const selected = picker.updatePermissionSelection([hidden.code, read.code], filtered, true);
  assert.deepEqual(selected, [hidden.code, read.code, write.code]);
  assert.deepEqual(picker.updatePermissionSelection([...selected, locked.code], filtered, false), [hidden.code, locked.code]);
});

test('create and edit share the accessible picker and render role-specific fields', () => {
  const read = catalogue.find(item => item.code === 'cafe.menu.read');
  const catalogueSubset = catalogue.filter(item => item.module === 'cafe');
  const props = { catalogue: catalogueSubset, onSave() {}, onClose() {} };
  const create = renderToStaticMarkup(createElement(Editor, props));
  assert.match(create, /Create Custom Role/);
  assert.match(create, /<input(?=[^>]*name="name")(?=[^>]*data-dialog-focus)[^>]*>/);
  assert.match(create, /name="code"/);
  assert.match(create, /Search permissions/);
  assert.match(create, /Access type/);
  assert.match(create, /Deselect all shown/);
  assert.match(create, /role="tablist"/);
  assert.match(create, /Review Role/);
  assert.match(create, /Permission modules/);
  assert.ok(create.includes(read.description));

  const role = { name: 'Shift lead', code: 'SHIFT_LEAD', description: 'Cafe access', version: 'fixture', permissions: [read.code] };
  const edit = renderToStaticMarkup(createElement(Editor, { ...props, role }));
  assert.match(edit, /Edit Custom Role/);
  assert.match(edit, /Shift lead/);
  assert.match(edit, /Review Changes/);
  assert.match(edit, /1 permission selected/);
  assert.doesNotMatch(edit, /name="code"/);
});

test('role code suggestions normalize accented names and fit existing limits', () => {
  assert.equal(picker.suggestRoleCode('Caf\u00e9 Shift Lead'), 'CAFE_SHIFT_LEAD');
  assert.equal(picker.suggestRoleCode(' 12 - Stock & reports '), 'STOCK_REPORTS');
  assert.equal(picker.suggestRoleCode('123'), '');
  assert.equal(picker.suggestRoleCode('a'.repeat(80)).length, 63);
});

test('module navigation and filtering keep selections across catalogue groups', () => {
  const cafe = catalogue.filter(item => item.module === 'cafe');
  const stock = catalogue.find(item => item.code === 'inventory.stock.read');
  const matches = picker.visiblePermissions(cafe, 'menu', 'Read');
  assert.deepEqual(matches.map(item => item.code), ['cafe.menu.read']);
  const selected = picker.updatePermissionSelection([stock.code], matches, true);
  assert.deepEqual([...picker.selectedPermissionGroups(catalogue, selected).keys()], ['inventory', 'cafe']);
  assert.deepEqual(picker.updatePermissionSelection(selected, matches, false), [stock.code]);
});
