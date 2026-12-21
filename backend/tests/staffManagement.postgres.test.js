const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const test = require('node:test');
const express = require('express');
const { pgBin } = require('./fixtures/staffSessionPostgres');
const { startOperationalStaffFixture } = require('./fixtures/operationalStaffFixture');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const { createStaffManagementRoutes } = require('../src/modules/staff/routes/staffManagementRoutes');

test('isolated protected management, role changes, real Staff setup and last Admin invariant', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, rollback } = await startOperationalStaffFixture(t, { management: true });
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://localhost:' + server.address().port;
  app.locals.staffAuthorization = createStaffAuthorizationConfig(pool,{ STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  const next = (_req,_res,forward) => forward();
  app.use('/api',createStaffAuthRouter(next,next));
  const management = createStaffManagementRoutes({ pool, origin });
  app.use('/api/admin',management.admin);
  app.use('/api/staff',createOperationalStaffRouter({ pool,origin,setup: management.setup }));

  async function request(path,{ body,token,cookie,method = body ? 'POST' : 'GET' } = {}) {
    const response = await fetch(origin + '/api/' + path,{ method,headers: {
      origin,'X-FitPod-Operational-Staff':'v1',...(body && {'Content-Type':'application/json'}),
      ...(token && {authorization:'Bearer ' + token}),...(cookie && {cookie}),
    },body: body ? JSON.stringify(body) : undefined });
    return { status: response.status,data: response.status === 204 ? null : (await response.json()).data,
      cookie: response.headers.get('set-cookie')?.split(';',1)[0] };
  }
  const results = await request('admin/auth/login',{ body:{ email: emails.admin,password } });
  assert.equal(results.status,200);
  const token = results.data.accessToken;
  const admin = (path,options = {}) => request('admin/' + path,{ ...options,token });
  assert.equal((await request('admin/staff')).status,401);
  const staff = await request('staff/auth/login',{ body:{ email: emails.reader,password } });
  assert.equal((await request('admin/staff',{ cookie: staff.cookie })).status,401);
  const roles = (await admin('roles')).data;
  const defaults = roles.filter(role => ['CAFE_OPERATOR','INVENTORY_OPERATOR'].includes(role.code));
  assert.equal(defaults.length,2);
  assert.deepEqual((await Promise.all(defaults.map(role => admin('roles/' + role.id))))
    .map(response => response.data.permissions.length).sort((a,b)=>a-b),[11,15]);
  const policy = (await admin('permissions')).data;
  assert.equal(policy.length,56);
  assert.ok(policy.some(item => item.classification === 'policy_pending' && !item.assignable));
  assert.equal((await admin('roles',{ body:{ code:'BAD_ADMIN',name:'Forbidden grant',description:'',permissions:['admin.cafe_menu.update'] } })).status,400);
  assert.equal((await admin('roles',{ body:{ code:'BAD_POLICY',name:'Pending capability',description:'',permissions:['cafe.pos_payments.record'] } })).status,400);
  const roleFields = { code:'FIXTURE_MIXED',name:'Fixture mixed',description:'Cross-module access',
    permissions:['cafe.menu.read','cafe.categories.read','cafe.menu.set_availability','inventory.stock.read'] };
  const role = await admin('roles',{ body:roleFields });
  assert.equal(role.status,201);
  assert.equal((await admin('roles',{ body:roleFields })).status,409);

  const protectedRole = roles.find(item => item.code === 'ADMIN');
  const protectedDetails = (await admin('roles/' + protectedRole.id)).data;
  assert.equal((await admin('roles/' + protectedRole.id,{ method:'PATCH',body:{ version:protectedDetails.version,name:'Changed',description:'',permissions:[] } })).status,403);
  const input = { name:'Fixture new Staff',email:'new-staff@staff-fixture.invalid',employeeCode:'PHASE04-NEW',phone:'',joinedDate:'',roleIds:[role.data.id,defaults[0].id] };
  assert.equal((await admin('staff',{ body:{ ...input,roleIds:[protectedRole.id] } })).status,400);
  assert.equal((await admin('staff?search=phase04-new')).data.total,0);
  const created = await admin('staff',{ body:input });
  assert.equal(created.status,201);
  const initial = created.data.account;
  assert.equal(initial.roles.length,2);
  assert.ok(initial.permissions.includes('inventory.stock.read'));
  assert.equal((await admin('staff',{ body:{...input,email:input.email.toUpperCase(),employeeCode:'DIFFERENT'} })).status,409);
  assert.equal((await request('staff/auth/login',{ body:{ email:input.email,password } })).status,401);

  const chosenPassword = randomBytes(18).toString('base64url');
  const setup = { code:created.data.setup.code,password:chosenPassword,confirmation:chosenPassword };
  assert.deepEqual((await Promise.all([request('staff/auth/setup',{body:setup}),request('staff/auth/setup',{body:setup})]))
    .map(response => response.status).sort(),[204,400]);
  const newSession = await request('staff/auth/login',{body:{email:input.email,password:chosenPassword}});
  assert.equal(newSession.status,200);
  assert.equal((await request('staff/cafe/menu',{cookie:newSession.cookie})).status,200);

  const details = (await admin('staff/' + initial.id)).data;
  const updated = await admin('staff/' + initial.id + '/roles',{method:'PUT',body:{ version:details.version,roleIds:[role.data.id] }});
  assert.equal(updated.data.roles.length,1);
  assert.equal((await admin('staff/' + initial.id + '/roles',{method:'PUT',body:{version:details.version,roleIds:[]} })).status,409);
  const revised = await admin('roles/' + role.data.id,{method:'PATCH',body:{
    version:role.data.version,name:role.data.name,description:'Inventory only',permissions:['inventory.stock.read'],
  }});
  assert.equal(revised.status,200);
  assert.equal((await request('staff/cafe/menu',{cookie:newSession.cookie})).status,403);
  assert.deepEqual((await request('staff/auth/me',{cookie:newSession.cookie})).data.permissions,['inventory.stock.read']);

  const current = (await admin('staff/' + initial.id)).data;
  const suspend = await admin('staff/' + initial.id + '/status',{body:{version:current.version,status:'SUSPENDED',reason:'Access review'}});
  assert.equal(suspend.status,200);
  assert.equal((await request('staff/auth/me',{cookie:newSession.cookie})).status,401);
  const reactivate = await admin('staff/' + initial.id + '/status',{body:{version:suspend.data.version,status:'ACTIVE',reason:'Access review'}});
  assert.equal(reactivate.status,200);
  assert.equal((await request('staff/auth/me',{cookie:newSession.cookie})).status,401);
  assert.equal((await admin('staff/' + initial.id,{method:'PATCH',body:{version:reactivate.data.version,name:'Updated Staff',phone:'',joinedDate:''} })).status,200);
  assert.equal((await admin('roles/' + role.data.id + '/deactivate',{body:{version:revised.data.version,reason:'Access review'} })).status,200);
  assert.deepEqual((await admin('staff/' + initial.id)).data.permissions,[]);
  const adminSelf = (await admin('staff/' + ids.admin)).data;
  assert.equal((await admin('staff/' + ids.admin + '/status',{body:{version:adminSelf.version,status:'SUSPENDED',reason:'Access review'} })).status,403);
  await assert.rejects(pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[ids.admin]),{code:'23514'});

  const { rows: [second] } = await pool.query("INSERT INTO public.users(name,email,password_hash,user_type) VALUES ('Second Admin','second@staff-fixture.invalid','fixture-disabled','STAFF') RETURNING id");
  await pool.query("INSERT INTO public.staff_profiles(user_id,role_id,employee_code) SELECT $1,id,'FIXTURE-second-admin' FROM public.roles WHERE code='ADMIN'",[second.id]);
  const concurrent = await Promise.allSettled([ids.admin,second.id].map(id =>
    pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[id])));
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length,1);
  assert.equal(concurrent.find(result => result.status === 'rejected').reason.code,'23514');
  assert.equal((await pool.query('SELECT public.staff_management_eligible_admin() AS ok')).rows[0].ok,true);
  const [baseline] = (await pool.query(await readFile(join(__dirname,'../database/checks/staff_management_isolated.sql'),'utf8'))).rows;
  assert.equal(baseline.eligible_admin_present,true);
  assert.equal(baseline.admin_guard_present,true);
  assert.equal(baseline.expanded_only_staff_profiles,'1');
  assert.equal(baseline.protected_grant_conflicts,'0');

  const audit = (await pool.query('SELECT * FROM public.staff_management_audit ORDER BY id')).rows;
  assert.equal(audit.length,8);
  assert.ok(audit.every(event => event.actor_id === ids.admin && event.correlation_id && event.occurred_at));
  const evidence = JSON.stringify(audit);
  for (const secret of [password,chosenPassword,setup.code,token]) assert.ok(!evidence.includes(secret));
  await assert.rejects(rollback());
});
