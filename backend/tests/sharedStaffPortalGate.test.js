const assert = require('node:assert/strict');
const test = require('node:test');
const { mountSharedStaffPortal } = require('../src/config/sharedStaffPortal');
const manifest = require('../database/checks/shared-staff-migration-manifest.json');

const endpoint = 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech';
const environment = {
  FITPOD_SHARED_STAFF_API: 'true',
  FITPOD_SHARED_STAFF_RBAC: 'true',
  FITPOD_SHARED_STAFF_ORIGIN: 'https://localhost:5173',
  FITPOD_SHARED_STAFF_DATABASE_URL: `postgresql://fitpod_staff_runtime@${endpoint}/fitpod_db`,
};

function response() {
  return {
    locals: {},
    set() { return this; },
    status(code) { this.code = code; return this; },
    json() { return this.code; },
  };
}

function setup(state) {
  let gate;
  let params;
  const db = {
    connection: { stream: { authorized: true } },
    query: async (_sql, values) => { params = values; return { rows: [state] }; },
    release() {},
  };
  const app = { locals: {}, use(route, handler) { if (route === '/api/staff') gate = handler; } };
  mountSharedStaffPortal(app, environment, () => ({ connect: async () => db }));
  return { gate, getParams: () => params };
}

function coreState(overrides = {}) {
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
    ...overrides,
  };
}

test('shared Staff gate binds both cafe-order hashes and treats the extension separately', async () => {
  const fixture = setup(coreState());
  const result = await fixture.gate({ secure: true }, response(), () => 'allowed');
  assert.equal(result, 'allowed');
  assert.deepEqual(fixture.getParams(), [
    manifest.portal.sha256,
    manifest.management.sha256,
    manifest.catalogue.sha256,
    manifest.cafeOrders.sha256,
    manifest.cafeOrdersRollback.sha256,
  ]);

  for (const state of [
    coreState({ orders: 'rolled_back' }),
    coreState({ orders: 'active', registered: 2, usable: 2 }),
  ]) {
    const current = setup(state);
    assert.equal(await current.gate({ secure: true }, response(), () => 'allowed'), 'allowed');
  }

  const drift = setup(coreState({ applied: 4 }));
  assert.equal(await drift.gate({ secure: true }, response(), () => 'allowed'), 503);
});
