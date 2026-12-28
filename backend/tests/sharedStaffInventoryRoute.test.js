const assert = require('node:assert/strict');
const express = require('express');
const test = require('node:test');
const { mountSharedStaffPortal } = require('../src/config/sharedStaffPortal');
const { sampleInventory } = require('../src/modules/inventory/repositories/sampleInventory');

const endpoint = 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech';
const token = 'A'.repeat(43);

function state() {
  return {
    database: 'fitpod_db',
    branch: 'br-green-sunset-ao1gag58',
    runtime: true,
    owner_member: false,
    bypass: false,
    applied: 3,
    expanded_authorization: true,
    staff_api: true,
    orders: null,
    registered: 0,
    usable: 0,
    management_reads: false,
    expanded_writers: false,
  };
}

function createFixture() {
  let permissions = [];
  const staffDb = {
    connection: { stream: { authorized: true } },
    async query(sql) {
      assert.match(sql, /fitpod_staff_schema_history/);
      return { rows: [state()] };
    },
    release() {},
  };
  const pool = {
    async connect() { return staffDb; },
    async query(sql) {
      if (sql.includes('staff_portal_sessions')) {
        return { rows: [{ id: 'staff-1', name: 'Inventory Reader', employeeCode: 'M05',
          expiresAt: new Date(Date.now() + 60_000), absoluteExpiresAt: new Date(Date.now() + 60_000),
          serverNow: new Date() }] };
      }
      if (sql.includes('staff_roles')) return { rows: [{ permissions }] };
      if (sql.includes('inventory.raw_materials')) return { rows: [{ id: 'M-1', code: 'M-1', name: 'Flour' }] };
      assert.fail(`Unexpected query: ${sql}`);
    },
  };
  const app = express();
  app.set('trust proxy', 'loopback');
  return {
    app,
    mount(origin, readers = {}) {
      mountSharedStaffPortal(app, {
        FITPOD_SHARED_STAFF_API: 'true',
        FITPOD_SHARED_STAFF_RBAC: 'true',
        FITPOD_SHARED_STAFF_ORIGIN: origin,
        FITPOD_SHARED_STAFF_DATABASE_URL: `postgresql://fitpod_staff_runtime@${endpoint}/fitpod_db`,
      }, () => pool, {
        readSamples: (page, grants) => sampleInventory(pool, page, grants),
        ...readers,
      });
    },
    setPermissions(value) { permissions = value; },
  };
}

async function request(server, path, cookie, origin) {
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: {
      host: `127.0.0.1:${port}`,
      origin,
      'x-forwarded-proto': 'https',
      'x-fitpod-operational-staff': 'v1',
      ...(cookie ? { cookie: `__Host-fitpod-operational-staff=${cookie}` } : {}),
    },
  });
  return { status: response.status, body: await response.json() };
}

test('shared Staff inventory samples route wires isolated reads and preserves authorization', async () => {
  const fixture = createFixture();
  const server = fixture.app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const origin = `https://127.0.0.1:${server.address().port}`;
  fixture.mount(origin);
  try {
    fixture.setPermissions(['inventory.stock.read', 'inventory.movements.read']);
    const allowed = await request(server, '/api/staff/inventory/samples/stock', token, origin);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.data.materials[0].name, 'Flour');

    const missingSession = await request(server, '/api/staff/inventory/samples/stock', undefined, origin);
    assert.equal(missingSession.status, 401);

    fixture.setPermissions([]);
    const forbidden = await request(server, '/api/staff/inventory/samples/stock', token, origin);
    assert.equal(forbidden.status, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('shared Staff route prefers the live reader when both readers are supplied', async () => {
  const fixture = createFixture();
  const server = fixture.app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const origin = `https://127.0.0.1:${server.address().port}`;
  fixture.mount(origin, {
    readInventory: async () => ({ status: 200, data: { source: 'public-m05', materials: [], menuItems: [], recipes: {} } }),
  });
  try {
    fixture.setPermissions(['inventory.stock.read']);
    const response = await request(server, '/api/staff/inventory/samples/stock', token, origin);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.source, 'public-m05');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
