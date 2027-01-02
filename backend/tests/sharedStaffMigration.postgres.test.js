const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const bcrypt = require('bcryptjs');
const { startFixtureDatabase, pgBin } = require('./fixtures/staffSessionPostgres');
const { executeSharedStaffFile, manifest } = require('../scripts/shared-staff-migration.cjs');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const { createStaffManagementRoutes } = require('../src/modules/staff/routes/staffManagementRoutes');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createStaffSessionRepository } = require('../src/modules/staff/repositories/staffSessionRepository');
const { mountSharedStaffPortal } = require('../src/config/sharedStaffPortal');
const { verifyLocalStaffStartup, verifyCoreOnly } = require('./fixtures/staffLocalStartup');

const read = file => readFile(path.join(__dirname,file),'utf8');
const email = 'phase05-admin@fixture.invalid';
const pass = randomBytes(18).toString('base64url');

async function fixture(t) {
  return startFixtureDatabase(t,{initialize:async db => {
    await db.query(await read('fixtures/rbacLegacyIdentity.sql'));
    await db.query(await read('../database/migrations/20261206_create_revoked_auth_sessions.sql'));
    await db.query(await read('../database/migrations/20261212_create_staff_session_tables.sql'));
    await db.query("INSERT INTO public.roles(name) VALUES ('ADMIN'),('CAFE_STAFF')");
    const hash = await bcrypt.hash(pass,4);
    await db.query("INSERT INTO public.users(name,email,password_hash,user_type) VALUES ('Fixture Admin',$1,$2,'STAFF'),"
      + " ('Fixture Customer','phase05-customer@fixture.invalid',$2,'CUSTOMER')",[email,hash]);
    await db.query(
      "INSERT INTO public.staff_profiles(user_id,role_id,employee_code) SELECT u.id,r.id,'PHASE05-ADMIN' FROM public.users u CROSS JOIN public.roles r WHERE u.user_type='STAFF' AND r.name='ADMIN';"
      + " INSERT INTO public.customer_profiles(user_id) SELECT id FROM public.users WHERE user_type='CUSTOMER'");
    await db.query(await read('../database/migrations/20261216_expand_staff_rbac.sql'));
    await db.query(
      "WITH inserted AS (INSERT INTO public.staff_sessions(user_id,tab_selector,portal,role_at_issue,created_at,last_activity_at,idle_expires_at)"
      + " SELECT user_id,gen_random_uuid(),'admin','ADMIN',now(),now(),now()+interval '15 minutes' FROM public.staff_profiles RETURNING id)"
      + " INSERT INTO public.staff_refresh_tokens(token_digest,session_id,generation,issued_at) SELECT decode(repeat('01',32),'hex'),id,1,now() FROM inserted");
    await db.query(
      "CREATE ROLE fitpod_staff_runtime NOLOGIN; CREATE ROLE fixture_customer_runtime NOLOGIN;"
      + " GRANT USAGE ON SCHEMA public TO fixture_customer_runtime;"
      + " GRANT SELECT (id,user_type), UPDATE (account_status) ON public.users TO fixture_customer_runtime;");
    await db.query(await read('fixtures/sharedStaffBusinessBaseline.sql'));
  }});
}

async function run(db,name) {
  const connection = await db.connect();
  try {
    return await executeSharedStaffFile(connection,name,{target:'disposable',checksum:manifest[name].sha256});
  } finally { connection.release(); }
}

async function snapshot(db) {
  const tables=['users','customer_profiles','staff_profiles','staff_sessions','staff_refresh_tokens','bookings','payments','wallets','wallet_transactions','booking_passcodes','cafe_items','cafe_categories'];
  return Object.fromEntries(await Promise.all(tables.map(async name => {
    const { rows:[{snapshot}] } = await db.query("SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),'[]'::jsonb) AS snapshot FROM public."+name+" r");
    return [name,snapshot];
  })));
}

// SET ROLE exercises the grants without creating a deployed server login role.
function runtime(pool) {
  async function connect() {
    const client = await pool.connect();
    try { await client.query('SET ROLE fitpod_staff_runtime'); }
    catch (error) { client.release(true); throw error; }
    return {
      query: (sql,params) => client.query(sql,params),
      release: discard => { void client.query('RESET ROLE').then(() => client.release(discard), () => client.release(true)); },
    };
  }
  return { connect, async query(sql,params) {
    const db=await connect();
    try { return await db.query(sql,params); }
    finally { db.release(); }
  }};
}

test('shared runtime composition allocates nothing when disabled or partially configured', () => {
  const fail = () => assert.fail('Staff routes or pool were initialized');
  mountSharedStaffPortal({use:fail},{},fail);
  mountSharedStaffPortal({use:fail},{FITPOD_SHARED_STAFF_API:'true'},fail);
  mountSharedStaffPortal({use:fail},{FITPOD_SHARED_STAFF_MANAGEMENT:'true',FITPOD_SHARED_STAFF_RBAC:'true'},fail);
});

test('shared schema forward, least privilege, compatibility, locking and activated APIs on a disposable target', { skip: !pgBin }, async t => {
  const pool = await fixture(t);
  const baseline = await snapshot(pool);
  // Observe a real incompatible table lock without issuing any write under it.
  const blocker=await pool.connect();
  try {
    await blocker.query('BEGIN; LOCK TABLE public.users IN ROW EXCLUSIVE MODE');
    const start=performance.now();
    await assert.rejects(run(pool,'portal'),{code:'55P03'});
    t.diagnostic('conflicting portal DDL aborted after ' + Math.round(performance.now()-start) + ' ms');
  } finally { await blocker.query('ROLLBACK'); blocker.release(); }
  for (const step of ['portal','management','catalogue','cafeOrders']) {
    const result = await run(pool,step);
    t.diagnostic(step + ' forward ' + result.durationMs + ' ms');
  }
  const registerExport = await read('../database/migrations/20261230_m05_export.sql');
  await pool.query(registerExport);
  await pool.query(await read('../database/rollbacks/20261230_m05_export.sql'));
  await pool.query(registerExport);
  const {rows:grants}=await pool.query('SELECT r.code AS role,p.code FROM public.role_permissions rp'
    +' JOIN public.roles r ON r.id=rp.role_id JOIN public.permissions p ON p.id=rp.permission_id');
  const defaults=require('../src/modules/staff/services/staffManagementPolicy').catalogue
    .flatMap(item=>item.defaults.map(role=>role+'/'+item.code));
  assert.deepEqual(grants.map(row=>row.role+'/'+row.code).sort(),defaults.sort());
  const after = await snapshot(pool);
  assert.deepEqual(after,baseline);
  await assert.rejects(run(pool,'cafeOrders'), {code:'P0001'});
  const adminSessions = createStaffSessionRepository(pool);
  const savedSession = baseline.staff_sessions[0];
  assert.equal((await adminSessions.eligibleSession(pool,savedSession.id,savedSession.user_id)).id,savedSession.id);
  await assert.rejects(run(pool,'portal'));
  const check=await read('../database/checks/shared-staff-after.sql');
  const reports=await pool.query(check);
  assert.equal(reports.flatMap(result=>result.rows).find(row=>Object.hasOwn(row,'missing_anchors')).missing_anchors,'0');
  const restricted = runtime(pool);
  await assert.rejects(restricted.query("SELECT password_hash FROM public.users"),{code:'42501'});
  await assert.rejects(restricted.query("UPDATE public.cafe_categories SET name='unpermitted'"),{code:'42501'});
  await assert.rejects(restricted.query("UPDATE public.fitpod_staff_activation SET staff_api=true"),{code:'42501'});
  await assert.rejects(restricted.query("SELECT generation FROM public.staff_management_admin_guard"),{code:'42501'});
  const { rows:[admin] }=await pool.query("SELECT id FROM public.users WHERE user_type='STAFF'");
  await assert.rejects(restricted.query("UPDATE public.users SET password_hash='unpermitted' WHERE id=$1",[admin.id]),{code:'42501'});
  await assert.rejects(restricted.query("UPDATE public.users SET account_status='SUSPENDED' WHERE user_type='CUSTOMER'"),{code:'42501'});
  const customer=await pool.connect();
  try {
    await customer.query('SET ROLE fixture_customer_runtime');
    assert.equal((await customer.query("UPDATE public.users SET account_status='SUSPENDED' WHERE user_type='CUSTOMER'")).rowCount,1);
    assert.equal((await customer.query("UPDATE public.users SET account_status='ACTIVE' WHERE user_type='CUSTOMER'")).rowCount,1);
  } finally { await customer.query('RESET ROLE'); customer.release(); }
  await assert.rejects(pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[admin.id]),{code:'23514'});
  await assert.rejects(pool.query('UPDATE public.staff_profiles SET role_id=NULL WHERE user_id=$1',[admin.id]),{code:'23514'});
  const { rows:[second] }=await pool.query("WITH u AS (INSERT INTO public.users(name,email,password_hash,user_type) VALUES ('Other Admin','phase05-other@fixture.invalid','disabled','STAFF') RETURNING id) INSERT INTO public.staff_profiles(user_id,role_id,employee_code) SELECT u.id,r.id,'PHASE05-SECOND' FROM u CROSS JOIN public.roles r WHERE r.code='ADMIN' RETURNING user_id");
  const reductions=await Promise.allSettled([admin.id,second.user_id].map(id=>pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[id])));
  assert.equal(reductions.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(reductions.find(r=>r.status==='rejected').reason.code,'23514');
  await pool.query("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1",[admin.id]);

  const app=express(); const server=app.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const http='http://localhost:'+server.address().port;
  const origin=http.replace('http:','https:');
  const passThrough=(_req,_res,next)=>next();
  app.locals.staffAuthorization=createStaffAuthorizationConfig(pool,{STAFF_JWT_SIGNING_KEY:randomBytes(32).toString('base64url')});
  app.use('/api',createStaffAuthRouter(passThrough,passThrough));
  const allowWrites=async(_req,res,next)=>{
    const {rows:[gate]}=await restricted.query('SELECT expanded_writers FROM public.fitpod_staff_activation WHERE singleton');
    return gate.expanded_writers ? next() : res.sendStatus(503);
  };
  const manager=createStaffManagementRoutes({pool:restricted,origin,shared:true,authorizeWrite:allowWrites,checkCompromised:async () => false});
  app.use('/api/admin',manager.admin);
  // The order validators import the repository transitively. Keep it on the fixture.
  const databaseModule=require.resolve('../src/shared/db/db');
  const previousDatabase=require.cache[databaseModule];
  require.cache[databaseModule]={exports:pool};
  t.after(()=>{
    if (previousDatabase) require.cache[databaseModule]=previousDatabase;
    else delete require.cache[databaseModule];
  });
  app.use('/api/staff',createOperationalStaffRouter({pool:restricted,origin,shared:true,setup:manager.setup,
    cafeOrderOperations: {
      validators: require('../src/modules/cafe/validators/cafeOrderValidators'),
      validateRequest: require('../src/shared/http/validateRequest'),
      // Exercise the real session and permission checks without writing an order.
      controller: { updateStaffStatus: (_req,res) => res.sendStatus(204) },
    },
  }));
  async function call(url,{body,token,cookie,method=body?'POST':'GET'}={}){
    const res=await fetch(http+'/api/'+url,{method,headers:{origin,'X-FitPod-Operational-Staff':'v1',...(body&&{'Content-Type':'application/json'}),...(token&&{authorization:'Bearer '+token}),...(cookie&&{cookie})},body:body?JSON.stringify(body):undefined});
    return {status:res.status,data:res.headers.get('content-type')?.includes('json')?(await res.json()).data:undefined,cookie:res.headers.get('set-cookie')?.split(';',1)[0]};
  }
  const {data:{accessToken:token}}=await call('admin/auth/login',{body:{email,password:pass}});
  const {data:roles}=await call('admin/roles',{token});
  const cafe=roles.find(role=>role.code==='CAFE_OPERATOR');
  const orderCodes=['cafe.orders.accept','cafe.orders.reject'];
  const catalogue=await call('admin/permissions',{token});
  assert.equal(catalogue.status,200);
  const orderPolicy=catalogue.data.filter(item=>orderCodes.includes(item.code));
  assert.equal(orderPolicy.length,2);
  assert.ok(orderPolicy.every(item=>item.assignable && item.classification==='implemented'));
  // Export is assignable only after registration and confers no default grant.
  const exportCode = 'operations.inventory_reports.export';
  assert.equal(catalogue.data.find(item => item.code === exportCode).assignable, true);
  assert.equal(grants.some(row => row.code === exportCode), false);
  const expected=require('../src/modules/staff/services/staffManagementPolicy').catalogue
    .filter(item=>item.assignable);
  const registered=(await pool.query('SELECT code,module FROM public.permissions WHERE is_active AND is_operationally_assignable ORDER BY code')).rows;
  assert.deepEqual(registered,expected.map(({code,module})=>({code,module})).sort((a,b)=>a.code<b.code?-1:1));
  assert.deepEqual(catalogue.data.filter(item=>item.assignable).map(item=>item.code).sort(),registered.map(item=>item.code));
  const account={name:'Disposable staff',email:'phase05-staff@fixture.invalid',employeeCode:'PHASE05-STAFF',phone:'',joinedDate:'',roleIds:[cafe.id]};
  assert.equal((await call('admin/staff',{token,body:account})).status,503);
  await pool.query('UPDATE public.fitpod_staff_activation SET staff_api=true,expanded_authorization=true,management_reads=true,expanded_writers=true');
  const creation=await call('admin/staff',{token,body:account});
  assert.equal(creation.status,201);
  assert.equal((await call('admin/staff',{token})).status,200);
  const password=randomBytes(18).toString('base64url');
  assert.equal((await call('staff/auth/setup',{body:{code:creation.data.setup.code,password,confirmation:password}})).status,204);
  const staff=await call('staff/auth/login',{body:{email:account.email,password}});
  assert.equal(staff.status,200);
  const menu=await call('staff/cafe/menu',{cookie:staff.cookie});
  assert.equal(menu.status,200);
  const availabilityPath='staff/cafe/menu/'+menu.data[0].id+'/availability';
  assert.equal((await call(availabilityPath,{cookie:staff.cookie,method:'PATCH',body:{version:menu.data[0].version,isAvailable:false}})).status,200);
  const {data:cafeRole}=await call('admin/roles/'+cafe.id,{token});
  for (const code of orderCodes) assert.ok(cafeRole.permissions.includes(code));
  const changeOrder=status=>call('staff/cafe/orders/ca11a000-0000-4000-8000-000000000001/status',
    {cookie:staff.cookie,method:'PATCH',body:{status,note:'Fixture decision'}});
  for (const status of ['accepted','rejected']) assert.equal((await changeOrder(status)).status,204);
  const path='admin/roles/'+cafe.id;
  const patch=body=>call(path,{method:'PATCH',token,body});
  const metadata={version:cafeRole.version,name:'Cafe fixture operator',description:'Metadata only'};
  const renamed=await patch(metadata);
  assert.equal(renamed.status,200);
  assert.deepEqual(renamed.data.permissions,cafeRole.permissions);
  let current=renamed.data;
  const base=current.permissions.filter(code=>!orderCodes.includes(code));
  for (const invalid of ['admin.cafe_menu.update','cafe.orders.unknown','cafe.pos_payments.record']) {
    assert.equal((await patch({...metadata,version:current.version,permissions:[invalid]})).status,400);
  }
  // Force the DB-level validation failure after the metadata UPDATE.
  await pool.query("UPDATE public.permissions SET is_active=false,deactivated_at=now() WHERE code='cafe.orders.reject'");
  assert.equal((await patch({...metadata,name:'Should roll back',version:current.version,permissions:base})).status,409);
  await pool.query("UPDATE public.permissions SET is_active=true,deactivated_at=NULL WHERE code='cafe.orders.reject'");
  const unchanged=await call(path,{token});
  assert.equal(unchanged.data.name,current.name);
  assert.equal(unchanged.data.version,current.version);
  assert.deepEqual(unchanged.data.permissions,current.permissions);
  for (const [accept,reject] of [[true,true],[false,true],[false,false],[true,false],[true,true]]) {
    const permissions=[...base,...orderCodes.filter((_,i)=>[accept,reject][i])];
    const saved=await patch({...metadata,version:current.version,permissions});
    assert.equal(saved.status,200);
    current=saved.data;
    assert.deepEqual(current.permissions,permissions.sort());
    assert.equal((await changeOrder('accepted')).status,accept?204:403);
    assert.equal((await changeOrder('rejected')).status,reject?204:403);
  }
  const edit={...metadata,version:current.version,permissions:base.filter(code=>code!=='cafe.menu.set_availability')};
  const concurrentEdits=await Promise.all([1,2].map(()=>call('admin/roles/'+cafe.id,{method:'PATCH',token,body:edit})));
  assert.deepEqual(concurrentEdits.map(result=>result.status).sort(),[200,409]);
  for (const status of ['accepted','rejected']) assert.equal((await changeOrder(status)).status,403);
  assert.equal((await call(availabilityPath,{cookie:staff.cookie,method:'PATCH',body:{version:menu.data[0].version,isAvailable:true}})).status,403);
  await t.test('the backend environment enables HTTPS Staff routes through Vite', async startup => {
    await pool.query('CREATE ROLE neondb_owner NOLOGIN');
    await verifyLocalStaffStartup(startup, {
      pool, email: account.email, password, customerPassword: pass, menuItemId: menu.data[0].id,
    });
  });
  await pool.query('UPDATE public.fitpod_staff_activation SET staff_api=false,expanded_authorization=false,management_reads=false,expanded_writers=false');
  await assert.rejects(run(pool,'catalogue-rollback'));
  await assert.rejects(run(pool,'management-rollback'));
  await assert.rejects(run(pool,'portal-rollback'));
});

test('Admin cutover preserves shared Staff runtime isolation and restores legacy eligibility', { skip: !pgBin }, async t => {
  const pool = await fixture(t);
  for (const step of ['portal','management','catalogue']) await run(pool,step);
  const restricted = runtime(pool);
  const { rows: [admin] } = await pool.query("SELECT id FROM public.users WHERE email=$1", [email]);
  const db = await pool.connect();
  try {
    await db.query("SELECT set_config('fitpod.admin_super_ids',$1,false)", ['{' + admin.id + '}']);
    await db.query(await read('../database/migrations/20261229_admin_rbac.sql'));
    assert.equal((await restricted.query('SELECT public.staff_management_eligible_admin() AS ok')).rows[0].ok,true);
    assert.equal((await restricted.query("SELECT * FROM public.fitpod_staff_login_credential($1)",[email])).rowCount,0);
    await assert.rejects(restricted.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[admin.id]),{code:'42501'});
    await assert.rejects(restricted.query("SELECT public.fitpod_change_admin_role($1,$1,'SYSTEM_ADMIN','')",[admin.id]),{code:'42501'});
    await assert.rejects(db.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[admin.id]),{code:'23514'});
    await assert.rejects(restricted.query("UPDATE public.staff_management_admin_guard SET admin_cutover_at=now()"),{code:'42501'});
    await db.query("UPDATE public.staff_management_admin_guard SET admin_cutover_at=clock_timestamp()-interval '15 minutes'");
    await db.query(await read('../database/rollbacks/20261229_admin_rbac.sql'));
    assert.equal((await restricted.query('SELECT public.staff_management_eligible_admin() AS ok')).rows[0].ok,true);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});

test('legacy ADMIN retirement preserves its identity and existing Super Admin guards', { skip: !pgBin }, async t => {
  const pool = await fixture(t);
  for (const step of ['portal','management','catalogue']) await run(pool,step);
  const db = await pool.connect();
  try {
    const {rows:[admin]} = await db.query("SELECT id FROM public.users WHERE email=$1",[email]);
    await db.query("SELECT set_config('fitpod.admin_super_ids',$1,false)",['{' + admin.id + '}']);
    await db.query(await read('../database/migrations/20261229_admin_rbac.sql'));
    const inspect = () => db.query(`SELECT id,is_active,deactivated_at,
      pg_get_functiondef('public.staff_management_guard_anchor()'::regprocedure) AS guard
      FROM public.roles WHERE code='ADMIN'`);
    const {rows:[before]} = await inspect();
    const retirement = await read('../database/proposals/20270101_retire_legacy_admin.sql');
    await db.query(retirement);
    const {rows:[after]} = await inspect();
    assert.equal(after.id,before.id);
    assert.equal(after.is_active,false);
    assert.ok(after.deactivated_at);
    assert.equal(after.guard,before.guard);
    assert.equal((await db.query('SELECT public.staff_management_eligible_admin() AS eligible')).rows[0].eligible,true);
    await assert.rejects(db.query("UPDATE public.roles SET is_active=true,deactivated_at=NULL WHERE code='ADMIN'"),{code:'23514'});
    await assert.rejects(db.query("DELETE FROM public.roles WHERE code='ADMIN'"),{code:'23514'});
    await assert.rejects(db.query(retirement));
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});

test('shared guarded unused rollback preserves the legacy baseline and prevents replay', { skip: !pgBin }, async t => {
  const pool=await fixture(t);
  const baseline=await snapshot(pool);
  await pool.query('CREATE ROLE neondb_owner NOLOGIN');
  for(const step of ['portal','management','catalogue','cafeOrders','cafeOrdersRollback','catalogue-rollback','management-rollback','portal-rollback']){
    if (step==='cafeOrders' || step==='catalogue-rollback') {
      await pool.query('UPDATE public.fitpod_staff_activation SET expanded_authorization=true,staff_api=true,management_reads=true');
      await verifyCoreOnly(t,pool);
      await pool.query('UPDATE public.fitpod_staff_activation SET expanded_authorization=false,staff_api=false,management_reads=false');
    }
    if (step==='cafeOrders') {
      await pool.query('UPDATE public.fitpod_staff_activation SET expanded_authorization=true');
      await assert.rejects(run(pool,step),{code:'P0001'});
      await pool.query('UPDATE public.fitpod_staff_activation SET expanded_authorization=false');
    }
    const result=await run(pool,step);
    if (step==='cafeOrdersRollback') {
      assert.equal((await pool.query("SELECT FROM public.permissions WHERE code IN ('cafe.orders.accept','cafe.orders.reject')")).rowCount,0);
      await assert.rejects(run(pool,'cafeOrders'),{code:'P0001'});
    }
    t.diagnostic(step+' '+result.durationMs+' ms');
  }
  assert.deepEqual(await snapshot(pool),baseline);
  await assert.rejects(run(pool,'portal'));
});
