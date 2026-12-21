const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.join(__dirname, '../database');
const manifest = require('../database/checks/shared-staff-migration-manifest.json');
const migration = fs.readFileSync(path.join(root, manifest.cafeOrders.path));
const rollback = fs.readFileSync(path.join(root, manifest.cafeOrdersRollback.path));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('Café order RBAC migration and rollback match their pinned Staff manifest checksums', () => {
  assert.equal(digest(migration), manifest.cafeOrders.sha256);
  assert.equal(digest(rollback), manifest.cafeOrdersRollback.sha256);
});

test('Café order RBAC migration registers and assigns only the missing accept/reject grants', () => {
  const sql = migration.toString('utf8');
  assert.match(sql, /\('cafe\.orders\.accept',\s*'cafe'/);
  assert.match(sql, /\('cafe\.orders\.reject',\s*'cafe'/);
  assert.match(sql, /WHERE r\.code = 'CAFE_OPERATOR'/);
  assert.match(sql, /staff_catalogue_shared/);
  assert.match(sql, /staff_cafe_order_rbac/);
  assert.match(sql, /staff_api OR expanded_authorization OR management_reads OR expanded_writers/);
});

test('Shared Staff activation refuses to mount until the new Café RBAC migration is applied', () => {
  const config = fs.readFileSync(path.join(__dirname, '../src/config/sharedStaffPortal.js'), 'utf8');
  assert.match(config, /staff_cafe_order_rbac/);
  assert.match(config, /manifest\.cafeOrders\.sha256/);
  assert.match(config, /state\.applied !== 4/);
});
