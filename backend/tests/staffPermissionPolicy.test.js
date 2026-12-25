const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const proposal = require('../database/catalogues/staff-rbac.phase-02.proposed.json');
const { catalogue, isOperational, permissionCodes } = require('../src/modules/staff/services/staffManagementPolicy');
const { mountSharedStaffPortal } = require('../src/config/sharedStaffPortal');

test('only approved, operational catalogue entries are assignable', () => {
  assert.equal(new Set(catalogue.map(item => item.code)).size, proposal.permissions.length);
  for (const item of proposal.permissions) {
    const allowed = item.classification === 'operational' && item.grant_policy === 'standard'
      && item.is_operationally_assignable === true;
    assert.equal(isOperational(item.code), allowed, item.code);
    if (allowed) {
      assert.ok(!item.code.startsWith('admin.'));
      assert.deepEqual(permissionCodes([item.code]), [item.code]);
    } else {
      assert.deepEqual(item.default_roles, []);
      assert.throws(() => permissionCodes([item.code]), { status: 400 });
    }
  }
  for (const input of [['unknown.action.write'], ['cafe.orders.read','cafe.orders.read'], [null]]) {
    assert.throws(() => permissionCodes(input), { status: 400 });
  }
});

test('operational endpoints and service permission literals are registered capabilities', () => {
  const modules = ['routes/operationalStaffRoutes.js','services/staffPortalService.js'];
  for (const file of modules) {
    const source = fs.readFileSync(path.resolve(__dirname,'../src/modules/staff',file),'utf8');
    const identifiers = [...source.matchAll(/['"]([a-z_]+\.[a-z_]+\.[a-z_]+)['"]/g)];
    assert.ok(identifiers.length);
    for (const [,code] of identifiers) {
      assert.ok(isOperational(code), code);
      assert.equal(catalogue.find(item => item.code === code).classification,'implemented',code);
    }
  }
});

test('shared gate distinguishes an absent order extension from drift and invalid core state', async () => {
  const script = fs.readFileSync(path.resolve(__dirname,'../scripts/apply-auth-migrations.cjs'),'utf8');
  const endpoint = script.match(/const productionPooler = '([^']+)'/)[1];
  const baseline = { database:'fitpod_db',branch:'br-green-sunset-ao1gag58',runtime:true,owner_member:false,
    bypass:false,applied:3,expanded_authorization:true,staff_api:true,orders:null,registered:0,usable:0 };
  let state;
  let gate;
  const app = { locals: {}, use(route,fn) { if (route === '/api/staff') gate=fn; } };
  const db = { connection:{stream:{authorized:true}}, query:async()=>({rows:[state]}),release(){} };
  mountSharedStaffPortal(app,{
    FITPOD_SHARED_STAFF_API:'true', FITPOD_SHARED_STAFF_RBAC:'true',
    FITPOD_SHARED_STAFF_ORIGIN:'https://localhost:5173',
    FITPOD_SHARED_STAFF_DATABASE_URL:'postgresql://fitpod_fixture@'+endpoint+'/fitpod_db',
  },()=>({connect:async()=>db}));
  async function check(overrides) {
    state={...baseline,...overrides};
    const res={locals:{},set(){return this;},status(code){this.code=code;return this;},json(){return this.code;}};
    return gate({secure:true},res,()=>res.locals.cafeOrdersUnavailable?'core':'all');
  }
  assert.equal(await check({}),'core');
  assert.equal(await check({orders:'rolled_back'}),'core');
  assert.equal(await check({orders:'active',registered:2,usable:2}),'all');
  for (const drift of [{applied:2},{runtime:false},{owner_member:true},{bypass:true},{staff_api:false},
    {orders:'invalid'},{registered:1},{orders:'active',registered:2,usable:1}]) {
    assert.equal(await check(drift),503);
  }
});
