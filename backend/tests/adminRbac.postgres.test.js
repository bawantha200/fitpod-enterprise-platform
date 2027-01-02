const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');
const test = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { startOperationalStaffFixture } = require('./fixtures/operationalStaffFixture');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createAdminPersistentSessions } = require('../src/modules/staff/config/adminPersistentSessions');
const { BROWSER_PROTOCOL, TAB_PROTOCOL, browserRefreshDigest } = require('../src/modules/staff/config/adminSessionProtocol');
const { MAX_TOKEN_LIFETIME } = require('../src/modules/staff/services/sessionVerification');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');
const { createAdminMonitoringRouter } = require('../src/modules/staff/routes/adminMonitoringRoutes');
const { createAdministratorAccountsRouter, mountAdministratorAccounts } = require('../src/modules/staff/routes/administratorAccountsRoutes');
const { createStaffManagementRoutes } = require('../src/modules/staff/routes/staffManagementRoutes');
const { createAdminPodRouter } = require('../src/modules/booking/routes/adminPodRoutes');
const { createAdminPodController } = require('../src/modules/booking/controllers/adminPodController');
const { requireAdminSession } = require('../src/modules/staff/middleware/requireAdminAuth');
const grants = require('../database/catalogues/admin-rbac.phase-02.json');
const sql = file => readFileSync(join(__dirname, '../database', file), 'utf8');
const forward = sql('migrations/20261229_admin_rbac.sql');
const rollback = sql('rollbacks/20261229_admin_rbac.sql');

async function issueFamilies(pool, userId) {
  const auth = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  return Promise.all([TAB_PROTOCOL, BROWSER_PROTOCOL].map(async protocol => {
    const { service } = createAdminPersistentSessions(pool, auth, {
      ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true', ADMIN_PERSISTENT_SESSION_PROTOCOL: protocol,
      ADMIN_SESSION_ORIGIN: 'https://admin.fixture.invalid',
    });
    const { data, raw } = await service.login({ userId }, null, true);
    const { sid, exp } = jwt.decode(data.accessToken);
    const cookie = protocol === BROWSER_PROTOCOL ? { digest: browserRefreshDigest(raw) }
      : { tabSelector: data.tabSelector, digest: createHash('sha256').update(raw).digest() };
    assert.ok(await service.authorize(userId, sid, exp));
    return { service, userId, sid, exp, cookie, role: data.user.role };
  }));
}

async function assertRetired(pool, families) {
  for (const { service, userId, sid, exp, cookie, role } of families) {
    const { rows: [session] } = await pool.query(`SELECT s.role_at_issue, s.revocation_reason, s.revoked_at,
      t.consumed_at FROM public.staff_sessions s JOIN public.staff_refresh_tokens t ON t.session_id=s.id
      WHERE s.id=$1 AND t.token_digest=$2`, [sid, cookie.digest]);
    assert.equal(session.role_at_issue, role);
    assert.equal(session.revocation_reason, 'role_changed');
    assert.ok(session.revoked_at);
    assert.equal(session.consumed_at, null);
    assert.equal(await service.authorize(userId, sid, exp), null);
    assert.equal((await service.refresh(cookie)).error, 'STAFF_SESSION_INVALID');
  }
}

if(process.env.FITPOD_ADMIN_WALLET_ACCEPTANCE==='1'){
  test('persistent Wallet acceptance', {skip:!pgBin},async t=>{
    const data=await fixture(t);
    await data.migrate([data.ids.admin,data.ids.second],[data.ids.system]);
    await require('./fixtures/adminWalletAcceptance')(t,data);
  });
}

async function fixture(t) {
  const data = await startOperationalStaffFixture(t, { management: true });
  const { pool, ids } = data;
  const emails = { ...data.emails };
  // The operational fixture includes a deliberate extra legacy assignment.
  await pool.query(`DELETE FROM public.staff_roles sr USING public.staff_profiles sp,public.roles r
    WHERE sp.user_id=$1 AND sr.staff_profile_id=sp.id AND sr.role_id=r.id AND r.code='ADMIN'`, [ids.combined]);
  await pool.query(sql('migrations/20261212_create_staff_session_tables.sql'));
  for (const name of ['second', 'system', 'unselected']) {
    emails[name] = name + '@admin-fixture.invalid';
    const { rows: [user] } = await pool.query(`INSERT INTO public.users(name,email,password_hash,user_type)
      SELECT $1,$2,password_hash,'STAFF' FROM public.users WHERE id=$3 RETURNING id`, [name, emails[name], ids.admin]);
    ids[name] = user.id;
    await pool.query(`WITH profile AS (INSERT INTO public.staff_profiles(user_id,role_id,employee_code)
      SELECT $1,id,$2 FROM public.roles WHERE code='ADMIN' RETURNING id,role_id)
      INSERT INTO public.staff_roles(staff_profile_id,role_id) SELECT id,role_id FROM profile`, [user.id, name]);
  }
  const migrate = async (supers, systems = []) => {
    const db = await pool.connect();
    try {
      await db.query("SELECT set_config('fitpod.admin_super_ids',$1,false),set_config('fitpod.admin_system_ids',$2,false)",
        ['{' + supers.join(',') + '}', '{' + systems.join(',') + '}']);
      await db.query(forward);
    } finally {
      await db.query('ROLLBACK');
      await db.query('RESET fitpod.admin_super_ids');
      await db.query('RESET fitpod.admin_system_ids');
      db.release();
    }
  };
  return { ...data, emails, migrate };
}

test('explicit cutover and rollback preserve profiles, hashes, grants and session history', { skip: !pgBin }, async t => {
  const { pool, ids, migrate } = await fixture(t);
  const identity = () => pool.query(`SELECT u.id, u.password_hash, sp.id AS profile, sp.role_id, sr.assigned_at
    FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
    JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=sp.role_id ORDER BY u.id`);
  const before = (await identity()).rows;
  const results = await pool.query(sql('checks/admin_rbac_preflight.sql'));
  assert.equal(results.find(result => result.fields.some(f => f.name === 'eligible')).rows.length, 4);
  await assert.rejects(migrate([]));
  await assert.rejects(migrate([ids.customer]));
  await assert.rejects(migrate([ids.admin], [ids.admin]));
  const legacy = await issueFamilies(pool, ids.unselected);
  await migrate([ids.admin], [ids.system]);
  await assertRetired(pool, legacy);
  for (const [role, permissions] of Object.entries(grants)) {
    const { rows } = await pool.query(`SELECT p.code FROM public.roles r JOIN public.role_permissions rp ON rp.role_id=r.id
      JOIN public.permissions p ON p.id=rp.permission_id WHERE r.code=$1 AND NOT p.is_operationally_assignable`, [role]);
    assert.deepEqual(rows.map(row => row.code).sort(), [...permissions].sort());
  }
  const { rows: [parity] } = await pool.query(sql('checks/staff_rbac_legacy_parity.sql'));
  assert.equal(parity.missing_eligible_admins, '0');
  assert.equal(parity.extra_eligible_admins, '0');
  await assert.rejects(pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1", [ids.admin]), { code: '23514' });
  await assert.rejects(pool.query("DELETE FROM public.role_permissions WHERE role_id=(SELECT id FROM public.roles WHERE code='SUPER_ADMIN')"), { code: '23514' });
  const current = [...await issueFamilies(pool, ids.admin), ...await issueFamilies(pool, ids.system)];
  const db = await pool.connect();
  try {
    await assert.rejects(db.query(rollback), /requires 15 minutes since verified cutover/);
    await db.query('ROLLBACK');
    for (const { service, userId, sid, exp } of current) assert.ok(await service.authorize(userId, sid, exp));
    // Advance only the disposable fixture's cutover marker, keeping the sessions live.
    await db.query(`UPDATE public.staff_management_admin_guard
      SET admin_cutover_at=clock_timestamp()-make_interval(secs => $1) WHERE singleton`, [MAX_TOKEN_LIFETIME]);
  } finally {
    db.release();
  }
  await pool.query(rollback);
  assert.deepEqual((await identity()).rows, before);
  await assertRetired(pool, current);
  await assertRetired(pool, legacy);
  assert.equal((await pool.query("SELECT code FROM public.permissions WHERE code LIKE 'admin.%'")).rowCount, 1);
});

test('direct API authorization, technical projections and stale token rejection', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://localhost:' + server.address().port;
  const auth = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  app.locals.staffAuthorization = auth;
  const next = (_req,_res,forward) => forward();
  const persistent = createAdminPersistentSessions(pool, auth, { ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true', ADMIN_SESSION_ORIGIN: origin });
  app.use('/api', createStaffAuthRouter(next,next));
  app.use(express.json());
  app.use('/api/admin/monitoring', createAdminMonitoringRouter(pool));
  app.use('/api/admin/administrator-accounts', createAdministratorAccountsRouter(pool));
  app.use('/api/admin/pods', createAdminPodRouter({ verifiedAdminMiddleware: requireAdminSession,
    handlers: createAdminPodController({
      listPods: async () => [{ hourly_rate: 500 }],
      setMaintenance: async id => ({ id, status: 'MAINTENANCE', hourly_rate: 500, device_key: 'sensitive' }),
    }) }));
  app.use('/api/admin', createStaffManagementRoutes({ pool, origin }).admin);

  async function request(path, token, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(origin + '/api/admin/' + path, { method, headers: {
      origin, 'Content-Type':'application/json', ...(token && { authorization:'Bearer ' + token }),
    }, body: JSON.stringify(body) });
    const data = response.headers.get('content-type')?.startsWith('application/json')
      ? (await response.json()).data : null;
    return { status: response.status, data };
  }
  const login = name => request('auth/login', null, { email: emails[name], password });
  const legacy = (await login('admin')).data.accessToken;
  await migrate([ids.admin,ids.second], [ids.system]);
  assert.equal((await request('roles',legacy)).status,403);
  assert.equal((await login('unselected')).status,401);
  const superAdmin = (await login('admin')).data;
  const system = (await login('system')).data;
  assert.equal(superAdmin.user.role,'SUPER_ADMIN');
  assert.equal(system.user.role,'SYSTEM_ADMIN');
  const token = system.accessToken;
  for (const account of [superAdmin, system]) {
    const identity = await request('auth/me', account.accessToken);
    assert.equal(identity.status, 200);
    assert.deepEqual(identity.data.permissions.sort(), [...grants[account.user.role]].sort());
  }
  const directoryPath = 'administrator-accounts';
  const superToken = superAdmin.accessToken;
  assert.deepEqual((await request(directoryPath + '/setup-capability', superToken)).data, { enabled:false });
  assert.equal((await request(directoryPath, superToken, {})).status,503);
  const foreignToken = (audience, role, userType = 'STAFF') => jwt.sign({
    userId: ids.system, userType, role, purpose: 'staff-access',
  }, auth.signingKey, { algorithm: 'HS256', issuer: 'fitpod', audience, subject: ids.system, expiresIn: 60 });
  for (const path of [directoryPath, directoryPath + '/' + ids.system, directoryPath + '/' + ids.system + '/audit']) {
    assert.equal((await request(path, token)).status, 403);
    for (const unauthorized of [null, legacy, foreignToken('fitpod-cafe', 'CAFE_STAFF'),
      foreignToken('fitpod-admin', 'SYSTEM_ADMIN', 'CUSTOMER'), 'invalid-token']) {
      assert.ok([401, 403].includes((await request(path, unauthorized)).status));
    }
  }
  const list = await request(directoryPath + '?search=SYSTEM&role=SYSTEM_ADMIN&status=ACTIVE', superToken);
  assert.equal(list.status, 200);
  assert.deepEqual(list.data.items.map(item => item.id), [ids.system]);
  assert.deepEqual(Object.keys(list.data.items[0]).sort(), ['email','employeeCode','id','name','role','status']);
  assert.equal((await request(directoryPath + '/' + ids.combined, superToken)).status, 404);
  const adminDetail = await request(directoryPath + '/' + ids.admin, superToken);
  assert.equal(adminDetail.status, 200);
  assert.deepEqual(Object.keys(adminDetail.data).sort(), ['createdAt','email','employeeCode','id','name','role','status','updatedAt']);
  for (const query of ['page=0', 'page=1&page=2', 'role=CAFE_STAFF', 'status=unknown', 'extra=1']) {
    assert.equal((await request(directoryPath + '?' + query, superToken)).status, 400);
  }
  const auditPath = directoryPath + '/' + ids.admin + '/audit';
  const originalAdminAccess = auth.identityRepository.findAdminAccess;
  try {
    for (const [grant, path] of [['admin.admin_membership.manage', directoryPath], ['admin.audit_logs.read', auditPath]]) {
      auth.identityRepository.findAdminAccess = async (...args) => {
        const access = await originalAdminAccess(...args);
        return { ...access, permissions: access.permissions.filter(code => code !== grant) };
      };
      assert.equal((await request(path, superToken)).status, 403);
    }
  } finally {
    auth.identityRepository.findAdminAccess = originalAdminAccess;
  }
  assert.equal((await request(auditPath, superToken)).status, 503);
  await pool.query(`CREATE VIEW public.fitpod_administrator_audit_read WITH (security_barrier=true) AS
    SELECT actor_id,target_id,action,occurred_at,correlation_id FROM public.staff_management_audit
    WHERE action IN ('admin.phase02.cutover','admin.operator_bootstrap','admin.role_changed')`);
  const history = await request(auditPath + '?action=admin.phase02.cutover', superToken);
  assert.equal(history.status, 200);
  assert.equal(history.data.items.length, 1);
  assert.deepEqual(Object.keys(history.data.items[0]).sort(), ['action','actorId','correlationId','occurredAt']);
  assert.deepEqual((await request(auditPath + '?action=admin.role_changed', superToken)).data.items, []);
  assert.equal((await request(auditPath + '?action=staff.created', superToken)).status, 400);
  await pool.query(`WITH accounts AS (
    INSERT INTO public.users(name,email,password_hash,user_type)
    SELECT 'Directory fixture '||n, 'directory-'||n||'@fixture.invalid', '!fixture','STAFF'
    FROM generate_series(1,21) n RETURNING id,name
  ), profiles AS (
    INSERT INTO public.staff_profiles(user_id,role_id,employee_code)
    SELECT accounts.id,r.id,replace(accounts.name,' ','-') FROM accounts CROSS JOIN public.roles r WHERE r.code='SYSTEM_ADMIN'
    RETURNING id,role_id
  ) INSERT INTO public.staff_roles(staff_profile_id,role_id) SELECT id,role_id FROM profiles`);
  const pageOne = await request(directoryPath + '?search=Directory+fixture&page=1', superToken);
  const pageTwo = await request(directoryPath + '?search=Directory+fixture&page=2', superToken);
  assert.equal(pageOne.data.items.length, 20);
  assert.equal(pageOne.data.hasNext, true);
  assert.equal(pageTwo.data.items.length, 1);
  assert.equal(pageTwo.data.hasNext, false);
  assert.ok(pageOne.data.items.every(item => item.id !== pageTwo.data.items[0].id));
  assert.equal((await request('roles',superAdmin.accessToken)).status,200);
  assert.equal((await request('monitoring/health',token)).status,200);
  await pool.query(`CREATE TABLE public.bookings (pod_id uuid, status text, start_time timestamptz, end_time timestamptz,
    deleted_at timestamptz, customer_id uuid, total_price numeric);
    INSERT INTO public.bookings VALUES (gen_random_uuid(),'CONFIRMED',now(),now()+interval '1 hour',null,gen_random_uuid(),500);
    CREATE TABLE public.cafe_orders (status text, created_at timestamptz, guest_name text, total_amount numeric);
    INSERT INTO public.cafe_orders VALUES ('PENDING', now(), 'Private', 600);
    CREATE TABLE public.raw_materials (id uuid, current_quantity numeric, minimum_quantity numeric, is_active boolean, unit_cost numeric);
    INSERT INTO public.raw_materials VALUES (gen_random_uuid(), 1, 2, true, 700);
    CREATE TABLE public.chatbot_settings (singleton_id int, enabled boolean, support_contact jsonb);
    INSERT INTO public.chatbot_settings VALUES (1,true,'{"phone":"private"}');`);
  const monitored = await request('monitoring/bookings',token);
  assert.deepEqual(Object.keys(monitored.data[0]).sort(), ['end_time','pod_id','start_time','status']);
  assert.deepEqual((await request('monitoring/orders',token)).data, [{ status:'PENDING', count:1 }]);
  assert.deepEqual(Object.keys((await request('monitoring/inventory',token)).data[0]).sort(),
    ['current_quantity','id','minimum_quantity']);
  assert.deepEqual((await request('monitoring/settings',token)).data, [{ chatbot_enabled:true,support_configured:true }]);
  assert.equal((await request('monitoring/integrations',token)).status,200);
  assert.equal((await request('monitoring/events',token)).status,200);
  assert.equal((await request('monitoring/health')).status,401);
  assert.equal((await request('auth/login',null,{ email:emails.system,password,role:'SUPER_ADMIN' })).status,400);
  assert.equal((await request('pods',token)).status,403);
  assert.equal((await request('staff',token)).status,403);
  assert.equal((await request('roles',token)).status,403);
  const maintenance = await request('pods/' + ids.admin + '/maintenance',token,{ maintenance:true });
  assert.deepEqual(maintenance.data, { id: ids.admin, status:'MAINTENANCE' });
  const version = (await pool.query('SELECT updated_at::text AS version FROM public.users WHERE id=$1',[ids.system])).rows[0].version;
  const target = 'staff/' + ids.system + '/admin-role';
  const body = { role:'SUPER_ADMIN',version };
  assert.equal((await request(target,token,body,'PUT')).status,403);
  assert.equal((await request(target,superAdmin.accessToken,body,'PUT')).status,404);
  assert.equal((await request('auth/me',token)).data.role,'SYSTEM_ADMIN');
  const session = await persistent.service.login({ userId:ids.system }, null, true);
  assert.equal(jwt.verify(session.data.accessToken,auth.signingKey).role,'SYSTEM_ADMIN');
  const cookie = { tabSelector:session.data.tabSelector, digest:createHash('sha256').update(session.raw).digest() };
  const refreshed = await persistent.service.refresh(cookie);
  assert.equal(refreshed.data.user.role,'SYSTEM_ADMIN');
  cookie.digest = createHash('sha256').update(refreshed.raw).digest();
  // Exercise the historical role-change function as the fixture owner. The
  // retired HTTP route cannot perform this operation with any application session.
  await pool.query('SELECT public.fitpod_change_admin_role($1,$2,$3,$4)',
    [ids.admin,ids.system,'SUPER_ADMIN',version]);
  assert.equal((await request('monitoring/health',token)).status,403);
  assert.equal((await persistent.service.refresh(cookie)).error,'STAFF_SESSION_INVALID');
  assert.equal(await persistent.service.authorize(ids.system,jwt.decode(session.data.accessToken).sid,jwt.decode(session.data.accessToken).exp),null);
  const changed = (await pool.query('SELECT updated_at::text AS version FROM public.users WHERE id=$1',[ids.system])).rows[0].version;
  await pool.query('SELECT public.fitpod_change_admin_role($1,$2,$3,$4)',
    [ids.admin,ids.system,'SYSTEM_ADMIN',changed]);
  assert.equal((await request('monitoring/health',token)).status,403);
  await pool.query("UPDATE public.staff_management_admin_guard SET admin_cutover_at=clock_timestamp()-interval '15 minutes'");
  await assert.rejects(pool.query(rollback), /Protected accounts changed/);
  await pool.query('ROLLBACK');
  auth.identityRepository.findAdminAccess = async () => { throw new Error('unavailable'); };
  assert.equal((await request('roles',superAdmin.accessToken)).status,503);
});

test('guarded legacy role-change revoke removes only runtime execution and can be rolled back', { skip: !pgBin }, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async () => {} });
  await pool.query('CREATE ROLE neondb_owner NOLOGIN; CREATE ROLE fitpod_shared_runtime NOLOGIN');
  await pool.query('CREATE DATABASE fitpod_db OWNER neondb_owner');
  const target = new Pool({ ...pool.options, password: pool.options.password, database: 'fitpod_db' });
  const db = await target.connect();
  try {
    await db.query(`SET SESSION AUTHORIZATION neondb_owner;
      CREATE FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text)
        RETURNS boolean LANGUAGE sql SECURITY DEFINER
        SET search_path=pg_catalog,pg_temp AS 'SELECT true';
      REVOKE ALL ON FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.fitpod_change_admin_role(uuid,uuid,text,text) TO fitpod_shared_runtime`);
    const revoke = sql('proposals/admin_legacy_role_change_revoke.sql');
    const restore = sql('proposals/admin_legacy_role_change_revoke_rollback.sql');
    const privilege = async () => (await db.query(`SELECT has_function_privilege('fitpod_shared_runtime',
      'public.fitpod_change_admin_role(uuid,uuid,text,text)', 'EXECUTE') AS allowed`)).rows[0].allowed;
    assert.equal(await privilege(), true);
    await assert.rejects(db.query(revoke), /Wrong qualification database/);
    await db.query('ROLLBACK');
    assert.equal(await privilege(), true);
    await db.query("SET neon.branch_id TO 'br-late-frost-aowmpi1h'");
    await db.query(revoke);
    assert.equal(await privilege(), false);
    await db.query('RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION fitpod_shared_runtime');
    await assert.rejects(db.query('SELECT public.fitpod_change_admin_role(NULL,NULL,NULL,NULL)'), { code: '42501' });
    await db.query('RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION neondb_owner');
    assert.equal((await db.query('SELECT public.fitpod_change_admin_role(NULL,NULL,NULL,NULL) AS result')).rows[0].result, true);
    await db.query(restore);
    assert.equal(await privilege(), true);
  } finally {
    db.release();
    await target.end();
  }
});

test('concurrent suspension cannot remove the last eligible Super Admin', { skip: !pgBin }, async t => {
  const { pool, ids, migrate } = await fixture(t);
  await migrate([ids.admin,ids.second]);
  const results = await Promise.allSettled([ids.admin,ids.second].map(id =>
    pool.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[id])));
  assert.equal(results.filter(result => result.status === 'fulfilled').length,1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code,'23514');
  assert.equal((await pool.query('SELECT id FROM public.fitpod_eligible_super_admins')).rowCount,1);
});

async function installSystemSetup(pool, { creatorMembership = false } = {}) {
  await pool.query(`CREATE ROLE neondb_owner NOLOGIN CREATEROLE; CREATE ROLE fitpod_shared_runtime NOLOGIN;
    CREATE ROLE fitpod_staff_app NOLOGIN;
    ${creatorMembership ? 'SET SESSION AUTHORIZATION neondb_owner;' : ''}
    CREATE ROLE fitpod_admin_setup_runtime LOGIN NOINHERIT;
    RESET SESSION AUTHORIZATION; ALTER ROLE neondb_owner SUPERUSER;
    CREATE VIEW public.fitpod_administrator_audit_read AS
      SELECT actor_id,target_id,action,occurred_at,correlation_id FROM public.staff_management_audit WHERE false`);
  const migration = sql('proposals/admin_system_setup.sql');
  await assert.rejects(pool.query(migration), /Wrong qualification target/);
  await pool.query('ROLLBACK');
  const ddl = await pool.connect();
  try {
    await ddl.query("SET SESSION AUTHORIZATION neondb_owner; SET neon.branch_id='br-late-frost-aowmpi1h'");
    await ddl.query(migration.replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'"));
    await ddl.query(sql('proposals/admin_system_setup_rollback.sql').replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'"));
    await ddl.query(migration.replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'"));
  } finally {
    await ddl.query('ROLLBACK; RESET SESSION AUTHORIZATION');
    ddl.release();
  }
  const setupPool = { async query(statement, args) {
    const db = await pool.connect();
    try {
      await db.query('SET SESSION AUTHORIZATION fitpod_admin_setup_runtime');
      return await db.query(statement, args);
    } finally {
      await db.query('RESET SESSION AUTHORIZATION');
      db.release();
    }
  } };
  return setupPool;
}

test('System Admin setup is browser-session bound, transactional and single use', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  await migrate([ids.admin], [ids.system]);
  const setupPool = await installSystemSetup(pool);
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = 'localhost:' + server.address().port;
  const origin = 'https://' + host;
  const auth = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  const persistent = createAdminPersistentSessions(pool, auth, {
    ADMIN_PERSISTENT_SESSIONS_ENABLED:'true', ADMIN_SESSION_ORIGIN:origin, ADMIN_PERSISTENT_SESSION_PROTOCOL:BROWSER_PROTOCOL,
  });
  app.locals.staffAuthorization = auth;
  app.locals.adminPersistentSessions = persistent;
  const testLogin = async userId => (await persistent.service.login({ userId }, null, true)).data.accessToken;
  const superToken = await testLogin(ids.admin);
  const otherToken = await testLogin(ids.admin);
  const system = await testLogin(ids.system);
  const sent = [];
  let delivery = 'failed';
  mountAdministratorAccounts(app, pool, { pool: setupPool, origin, delivery: {
    verified:true,
    async sendSetup(message) {
      sent.push(message);
      if (delivery === 'unknown') throw new Error('Mock provider stopped responding');
      return delivery;
    },
  } });
  const root = '/api/admin/administrator-accounts';
  async function request(path, token, input, requestOrigin = origin) {
    const response = await fetch('http://' + host + path, { method:input ? 'POST' : 'GET',
      headers:{ origin:requestOrigin, 'Content-Type':'application/json', ...(token && { authorization:'Bearer ' + token }) },
      body:input ? JSON.stringify(input) : undefined });
    return { status:response.status, body:response.status===204 ? null : await response.json() };
  }
  const account = { name:'Setup Fixture', email:'setup@admin-fixture.invalid', employeeCode:'SETUP-1',
    reason:'Staff onboarding', password };
  assert.deepEqual((await request(root+'/setup-capability',superToken)).body.data,{enabled:true});
  assert.equal((await request(root, null, account)).status,401);
  assert.equal((await request(root, system, account)).status,403);
  assert.equal((await request(root, superToken, { ...account,role:'SUPER_ADMIN' })).status,400);
  assert.equal((await request(root, superToken, account, 'https://other.fixture.invalid')).status,403);
  assert.equal((await request(root, superToken, { ...account, password:'incorrect' })).status,403);
  assert.equal((await request(root, superToken, { ...account, email:emails.system })).status,409);
  assert.equal((await request(root, superToken, { ...account, email:emails.inactive.toUpperCase() })).status,409);
  const authId = jwt.decode(superToken).sid;
  const otherId = jwt.decode(otherToken).sid;
  const intent = { operation:'create',name:'Proof Fixture',email:'proof@admin-fixture.invalid',employeeCode:'PROOF-1',reason:'Staff onboarding' };
  const { rows:[{ verifier }] } = await setupPool.query('SELECT verifier FROM public.fitpod_admin_setup_actor($1,$2)',[ids.admin,authId]);
  const { rows:[{ proof }] } = await setupPool.query('SELECT public.fitpod_admin_setup_authorize($1,$2,$3,$4) AS proof',
    [ids.admin,authId,verifier,intent]);
  const issue = (sid, request) => setupPool.query('SELECT * FROM public.fitpod_admin_setup_issue($1,$2,$3,$4,$5)',
    [ids.admin,sid,proof,request,randomBytes(32)]);
  assert.equal((await issue(otherId,intent)).rowCount,0);
  assert.equal((await issue(authId,{ ...intent,employeeCode:'DIFFERENT' })).rowCount,0);
  await pool.query("UPDATE public.fitpod_admin_setup_proof SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[proof]);
  assert.equal((await issue(authId,intent)).rowCount,0);

  await pool.query(`CREATE FUNCTION public.fixture_fail_setup_audit() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN RAISE EXCEPTION ''fixture audit failure''; END';
    CREATE TRIGGER fixture_fail_setup_audit BEFORE INSERT ON public.fitpod_admin_setup_audit
    FOR EACH ROW EXECUTE FUNCTION public.fixture_fail_setup_audit()`);
  assert.equal((await request(root,superToken,account)).status,503);
  assert.equal((await pool.query('SELECT 1 FROM public.users WHERE email=$1',[account.email])).rowCount,0);
  assert.equal(sent.length,0);
  await pool.query('DROP TRIGGER fixture_fail_setup_audit ON public.fitpod_admin_setup_audit');
  const creations = await Promise.all([request(root,superToken,account),request(root,superToken,account)]);
  assert.deepEqual(creations.map(result=>result.status).sort(),[201,409]);
  const created = creations.find(result=>result.status===201).body.data;
  assert.deepEqual(Object.keys(created).sort(),['delivery','id','status']);
  assert.equal(created.delivery,'failed');
  assert.equal(sent.length,1);
  const subject = created.id;
  const access = await pool.query(`SELECT u.account_status,r.code,sr.assigned_by FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
    JOIN public.roles r ON r.id=sp.role_id JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id WHERE u.id=$1`,[subject]);
  assert.deepEqual(access.rows,[{account_status:'SUSPENDED',code:'SYSTEM_ADMIN',assigned_by:ids.admin}]);
  const loginService = require('../src/modules/staff/services/staffLoginService').createStaffLoginService();
  assert.equal(await auth.identityRepository.findEligibleStaff(ids.customer), null);
  assert.ok(await auth.identityRepository.findStaffCredentials(emails.combined, ['CAFE_STAFF']));
  const newPassword = randomBytes(20).toString('base64url');
  const loginNew = () => loginService({ email:account.email, password:newPassword }, { audience:'fitpod-admin',role:['SYSTEM_ADMIN'] },auth);
  assert.equal(await loginNew(),null);
  const code = index => new URL(sent[index].setupUrl).hash.slice(1);
  const complete = value => request('/api/administrator-setup',null,{ code:value,password:newPassword,confirmation:newPassword });
  assert.equal((await complete(code(0))).status,400);
  assert.equal((await complete(randomBytes(32).toString('base64url'))).status,400);
  delivery = 'unknown';
  assert.equal((await request(root+'/'+subject+'/setup',superToken,{password})).body.data.delivery,'unknown');
  assert.equal((await complete(code(1))).status,400);
  await pool.query("UPDATE public.fitpod_admin_setup SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",[subject]);
  delivery = 'accepted';
  assert.equal((await request(root+'/'+subject+'/setup',superToken,{password})).body.data.delivery,'accepted');
  assert.equal((await complete(code(1))).status,400);
  await pool.query("UPDATE public.fitpod_admin_setup SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",[subject]);
  assert.equal((await complete(code(2))).status,400);
  assert.equal((await request(root+'/'+subject+'/setup',superToken,{password})).status,200);
  const activated = await Promise.all([complete(code(3)),complete(code(3))]);
  assert.deepEqual(activated.map(result=>result.status).sort(),[204,400]);
  assert.equal((await loginNew()).user.role,'SYSTEM_ADMIN');
  const identity = await auth.identityRepository.findAdminAccess(subject,'SYSTEM_ADMIN');
  assert.deepEqual(identity.permissions,[...grants.SYSTEM_ADMIN].sort());
  assert.deepEqual((await auth.identityRepository.findAdminAccess(ids.admin,'SUPER_ADMIN')).permissions,[...grants.SUPER_ADMIN].sort());
  const history = await request(root+'/'+subject+'/audit',superToken);
  assert.equal(history.status,200);
  assert.equal(history.body.data.items.length,5);
  assert.ok(history.body.data.items.every(item=>Object.keys(item).sort().join(',')==='action,actorId,correlationId,occurredAt'));
  assert.ok(sent.every(item=>!JSON.stringify(history.body).includes(new URL(item.setupUrl).hash.slice(1))));
  assert.equal((await pool.query('SELECT token_digest IS NULL AS cleared FROM public.fitpod_admin_setup WHERE user_id=$1',[subject])).rows[0].cleared,true);
  assert.equal((await request(root+'/'+subject+'/setup',superToken,{password})).status,409);

  const legacyDb = await pool.connect();
  try {
    await legacyDb.query('GRANT UPDATE, SELECT(id) ON public.users TO fitpod_shared_runtime; SET SESSION AUTHORIZATION fitpod_shared_runtime');
    await assert.rejects(legacyDb.query('SELECT * FROM public.fitpod_admin_setup'),{code:'42501'});
    await assert.rejects(legacyDb.query('SELECT public.fitpod_admin_setup_complete(NULL,NULL)'),{code:'42501'});
    assert.equal((await legacyDb.query("UPDATE public.users SET name='Customer fixture update' WHERE id=$1",[ids.customer])).rowCount,1);
    await assert.rejects(legacyDb.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[subject]),{code:'42501'});
    await legacyDb.query("RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION neondb_owner; SET neon.branch_id='br-late-frost-aowmpi1h'");
    await legacyDb.query('DELETE FROM public.staff_roles sr USING public.staff_profiles sp WHERE sr.staff_profile_id=sp.id AND sp.user_id=$1',[subject]);
    await assert.rejects(legacyDb.query(sql('proposals/admin_system_setup_rollback.sql')
      .replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'")), /Setup data exists/);
    await legacyDb.query('ROLLBACK');
  } finally {
    await legacyDb.query('ROLLBACK; RESET SESSION AUTHORIZATION; RESET neon.branch_id');
    legacyDb.release();
  }
  assert.equal((await request(root+'/'+subject+'/audit',superToken)).body.data.items.length,5);
});

test('System Admin lifecycle retires credentials atomically and isolates reset challenges', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  await migrate([ids.admin, ids.second], [ids.system]);
  const setupPool = await installSystemSetup(pool);
  const migration = sql('proposals/admin_system_lifecycle.sql');
  const rollbackLifecycle = sql('proposals/admin_system_lifecycle_rollback.sql');
  const localSql = statement => statement.replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'");
  await assert.rejects(pool.query(migration), /Wrong qualification target/);
  const ddl = await pool.connect();
  try {
    await ddl.query("SET SESSION AUTHORIZATION neondb_owner; SET neon.branch_id='br-late-frost-aowmpi1h'");
    await ddl.query(localSql(migration));
    await ddl.query(localSql(rollbackLifecycle));
    await ddl.query(localSql(migration));
  } finally {
    await ddl.query('ROLLBACK; RESET SESSION AUTHORIZATION; RESET neon.branch_id');
    ddl.release();
  }

  const app = express();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = 'localhost:' + server.address().port;
  const origin = 'https://' + host;
  const auth = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  const persistent = createAdminPersistentSessions(pool, auth, {
    ADMIN_PERSISTENT_SESSIONS_ENABLED:'true', ADMIN_PERSISTENT_SESSION_PROTOCOL:BROWSER_PROTOCOL, ADMIN_SESSION_ORIGIN:origin,
  });
  app.locals.staffAuthorization = auth;
  app.locals.adminPersistentSessions = persistent;
  const { createAdministratorSetup } = require('../src/modules/staff/services/administratorSetup');
  const disabled = createAdministratorSetup({ pool:setupPool, readPool:pool, origin, lifecycle:true });
  app.use('/without-delivery', createAdministratorAccountsRouter(pool, { setup:disabled }));
  const stateless = express();
  stateless.locals.staffAuthorization = auth;
  stateless.get('/', requireAdminSession, (_req,res) => res.json({ ok:true }));
  app.use('/stateless', stateless);

  const sessions = await persistent.service.login({ userId:ids.admin }, null, true);
  const superToken = sessions.data.accessToken;
  const systemToken = (await persistent.service.login({ userId:ids.system }, null, true)).data.accessToken;
  await assert.rejects(setupPool.query('SELECT verifier FROM public.fitpod_admin_setup_actor($1,$2)',
    [ids.admin,jwt.decode(superToken).sid]), {code:'42501'});
  const loginService = require('../src/modules/staff/services/staffLoginService').createStaffLoginService();
  const login = value => loginService({ email:emails.system,password:value }, { audience:'fitpod-admin',role:['SYSTEM_ADMIN'] },auth);
  const oldStateless = (await login(password)).accessToken;

  const sent = [];
  let outcome = 'failed';
  mountAdministratorAccounts(app,pool,{ pool:setupPool, origin, lifecycle:true, delivery:{
    verified:true,
    sendSetup() { throw new Error('Setup delivery is unused in this fixture'); },
    async sendReset(request) { sent.push(request); return outcome; },
  } });

  const root = '/api/admin/administrator-accounts';
  const subject = root + '/' + ids.system;
  async function request(path, { token = superToken, body } = {}) {
    const response = await fetch('http://' + host + path, { method:body ? 'POST' : 'GET',
      headers:{ origin,'Content-Type':'application/json',...(token && { Authorization:'Bearer ' + token }) },
      body:body ? JSON.stringify(body) : undefined });
    return { status:response.status, data:response.status===204 ? null : (await response.json()).data };
  }
  const detail = async (path=subject) => (await request(path)).data;
  const version = async () => (await detail()).version;
  const mutate = async (operation, data, at=subject, token=superToken) => request(at+'/lifecycle/'+operation, {
    token, body:{ password,version:await version(),...data },
  });
  const reason = { reason:'Access review' };
  const resetReason = { reason:'Credential recovery' };
  assert.deepEqual((await request(root+'/setup-capability')).data,{ enabled:true,lifecycle:true,reset:true });
  assert.deepEqual((await request('/without-delivery/setup-capability')).data,{ enabled:false,lifecycle:true,reset:false });
  const pending = await request(root,{ body:{ name:'Pending lifecycle fixture',email:'pending-lifecycle@fixture.invalid',
    employeeCode:'LIFE-PENDING',reason:'Staff onboarding',password } });
  assert.equal(pending.status,201);
  const pendingPath = root+'/'+pending.data.id;
  const pendingVersion = (await detail(pendingPath)).version;
  assert.equal((await mutate('reactivate',{ ...reason,version:pendingVersion },pendingPath)).status,409);
  assert.equal((await mutate('reset',{ ...resetReason,version:pendingVersion },pendingPath)).status,409);
  assert.equal((await mutate('reset',resetReason,'/without-delivery/'+ids.system)).status,503);
  assert.equal((await detail()).status,'ACTIVE');
  assert.equal(sent.length,0);
  assert.equal((await mutate('suspend',reason,subject,systemToken)).status,403);
  assert.equal((await mutate('suspend',reason,subject,null)).status,401);
  assert.equal((await mutate('suspend',reason,root+'/'+ids.admin)).status,403);
  assert.equal((await mutate('suspend',reason,root+'/'+ids.second)).status,403);
  assert.equal((await mutate('suspend',reason,root+'/'+ids.customer)).status,403);
  assert.equal((await mutate('suspend',reason,root+'/'+ids.combined)).status,403);
  assert.equal((await mutate('suspend',{ ...reason,password:'incorrect' })).status,403);
  assert.equal((await mutate('profile',{ name:'Not saved',email:'blocked@admin-fixture.invalid' })).status,400);

  const sharedVersion = await version();
  const edits = await Promise.all(['Updated fixture','Alternate fixture'].map(name=>mutate('profile',{ name,version:sharedVersion })));
  assert.deepEqual(edits.map(result=>result.status).sort(),[200,409]);
  assert.equal(edits.find(result=>result.status===409).data.code,'ADMIN_RECORD_STALE');
  assert.equal((await detail()).email,emails.system);
  assert.notEqual(await version(),sharedVersion);

  const originals = await issueFamilies(pool,ids.system);
  const beforeFailed = await version();
  await pool.query(`CREATE FUNCTION public.fixture_lifecycle_failure() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN RAISE EXCEPTION ''fixture audit failure''; END';
    CREATE TRIGGER fixture_lifecycle_failure BEFORE INSERT ON public.fitpod_admin_lifecycle_audit
    FOR EACH ROW EXECUTE FUNCTION public.fixture_lifecycle_failure()`);
  assert.equal((await mutate('suspend',reason)).status,503);
  assert.equal(await version(),beforeFailed);
  assert.equal((await request('/stateless',{ token:oldStateless })).status,200);
  await pool.query('DROP TRIGGER fixture_lifecycle_failure ON public.fitpod_admin_lifecycle_audit');
  assert.equal((await mutate('suspend',reason)).status,200);
  assert.equal((await detail()).status,'SUSPENDED');
  assert.equal(await login(password),null);
  assert.ok([401,403].includes((await request('/stateless',{ token:oldStateless })).status));
  for (const family of originals) assert.equal((await family.service.refresh(family.cookie)).error,'STAFF_SESSION_INVALID');
  assert.equal((await mutate('reactivate',reason)).status,200);
  assert.equal((await detail()).status,'ACTIVE');
  assert.ok(await login(password));
  for (const family of originals) assert.equal((await family.service.refresh(family.cookie)).error,'STAFF_SESSION_INVALID');

  const revoking = await issueFamilies(pool,ids.system);
  const freshStateless = (await login(password)).accessToken;
  await pool.query(`INSERT INTO public.staff_portal_sessions(token_digest,user_id,created_at,last_activity_at)
    VALUES ($1,$2,now(),now())`,[randomBytes(32),ids.system]);
  const revoked = await mutate('revoke-sessions',reason);
  assert.equal(revoked.status,200);
  assert.ok(revoked.data.revokedCount>=3);
  assert.equal((await detail()).status,'ACTIVE');
  assert.ok([401,403].includes((await request('/stateless',{ token:freshStateless })).status));
  for (const family of revoking) assert.equal((await family.service.refresh(family.cookie)).error,'STAFF_SESSION_INVALID');
  await assert.rejects(pool.query('UPDATE public.staff_sessions SET revoked_at=NULL WHERE id=$1',[revoking[0].sid]), {code:'42501'});

  const beforeReset = await issueFamilies(pool,ids.system);
  const resetStateless = (await login(password)).accessToken;
  assert.equal((await mutate('reset',resetReason)).data.delivery,'failed');
  assert.equal((await detail()).reset.delivery,'failed');
  assert.equal(await login(password),null);
  assert.ok([401,403].includes((await request('/stateless',{ token:resetStateless })).status));
  for (const family of beforeReset) assert.equal((await family.service.refresh(family.cookie)).error,'STAFF_SESSION_INVALID');
  assert.equal((await mutate('reactivate',reason)).status,409);

  const newPassword = randomBytes(24).toString('base64url');
  const code = index => new URL(sent[index].resetUrl).hash.slice(1);
  const complete = (index,path='/api/administrator-setup/reset') => request(path, {
    token:null,body:{ code:code(index),password:newPassword,confirmation:newPassword },
  });
  assert.equal(await complete(0).then(result=>result.status),400);
  outcome = 'accepted';
  assert.equal((await mutate('reset',resetReason)).data.delivery,'accepted');
  assert.equal(sent[1].expiresInSeconds,900);
  assert.equal((await complete(1,'/api/administrator-setup')).status,400);
  await pool.query("UPDATE public.fitpod_admin_reset SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",[ids.system]);
  assert.equal((await complete(1)).status,400);
  assert.equal((await detail()).reset.status,'EXPIRED');
  assert.equal((await mutate('reset',resetReason)).status,200);
  assert.equal((await complete(1)).status,400);
  const completed = await Promise.all([complete(2),complete(2)]);
  assert.deepEqual(completed.map(result=>result.status).sort(),[204,400]);
  assert.equal(await login(password),null);
  assert.equal((await login(newPassword)).user.role,'SYSTEM_ADMIN');
  assert.equal((await detail()).reset,null);
  assert.equal((await mutate('suspend',reason)).status,200);
  assert.equal((await mutate('reset',resetReason)).status,200);
  assert.equal((await complete(3)).status,204);
  assert.equal((await detail()).status,'SUSPENDED');
  assert.equal(await login(newPassword),null);
  assert.equal((await mutate('reactivate',reason)).status,200);
  assert.ok(await login(newPassword));

  const history = (await request(subject+'/audit')).data.items;
  assert.ok(history.some(item=>item.action==='admin.sessions_revoked' && item.revokedCount===revoked.data.revokedCount && item.reason===reason.reason));
  assert.ok(history.some(item=>item.action==='admin.reset_completed'));
  assert.ok(sent.every(item=>!JSON.stringify(history).includes(new URL(item.resetUrl).hash.slice(1))));
  assert.equal((await pool.query('SELECT token_digest IS NULL AS cleared FROM public.fitpod_admin_reset WHERE user_id=$1',[ids.system])).rows[0].cleared,true);
  assert.deepEqual((await auth.identityRepository.findAdminAccess(ids.system,'SYSTEM_ADMIN')).permissions,[...grants.SYSTEM_ADMIN].sort());
  assert.deepEqual((await auth.identityRepository.findAdminAccess(ids.admin,'SUPER_ADMIN')).permissions,[...grants.SUPER_ADMIN].sort());
  const operator = await pool.connect();
  try {
    await operator.query("SET SESSION AUTHORIZATION neondb_owner; SET neon.branch_id='br-late-frost-aowmpi1h'");
    await assert.rejects(operator.query(localSql(rollbackLifecycle)),/Lifecycle data exists/);
  } finally {
    await operator.query('ROLLBACK; RESET SESSION AUTHORIZATION; RESET neon.branch_id');
    operator.release();
  }
});

test('Protected Administrator approval requires independent live authority and executes once', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  await migrate([ids.admin,ids.second],[ids.system]);
  const writePool = await installSystemSetup(pool, { creatorMembership: true });
  const localSql = name => sql('proposals/'+name+'.sql').replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'");
  await assert.rejects(pool.query(sql('proposals/admin_dual_approval.sql')), /Wrong qualification target/);
  const owner = async work => {
    const db=await pool.connect();
    try {
      await db.query("SET SESSION AUTHORIZATION neondb_owner; SET neon.branch_id='br-late-frost-aowmpi1h'");
      return await work(db);
    } finally { await db.query('ROLLBACK; RESET SESSION AUTHORIZATION; RESET neon.branch_id'); db.release(); }
  };
  await owner(async db => {
    const check = async expected => assert.equal((await db.query('SELECT public.fitpod_admin_writer_isolated() AS safe')).rows[0].safe,expected);
    const { rows:[edge] } = await db.query(`SELECT admin_option,inherit_option,set_option
      FROM pg_auth_members WHERE roleid='fitpod_admin_setup_runtime'::regrole AND member='neondb_owner'::regrole AND grantor=10`);
    assert.deepEqual(edge,{admin_option:true,inherit_option:false,set_option:false});
    await check(true);
    await db.query('CREATE ROLE fixture_unexpected NOLOGIN');
    for (const [grant,revoke] of [
      ['GRANT fixture_unexpected TO fitpod_admin_setup_runtime','REVOKE fixture_unexpected FROM fitpod_admin_setup_runtime'],
      ['GRANT fitpod_admin_setup_runtime TO fixture_unexpected','REVOKE fitpod_admin_setup_runtime FROM fixture_unexpected'],
      ['GRANT fitpod_admin_setup_runtime TO neondb_owner WITH SET TRUE','GRANT fitpod_admin_setup_runtime TO neondb_owner WITH SET FALSE'],
      ['ALTER ROLE fitpod_admin_setup_runtime BYPASSRLS','ALTER ROLE fitpod_admin_setup_runtime NOBYPASSRLS'],
      ['GRANT UPDATE(name) ON public.users TO fitpod_admin_setup_runtime','REVOKE UPDATE(name) ON public.users FROM fitpod_admin_setup_runtime'],
      ['GRANT CREATE ON SCHEMA public TO fitpod_admin_setup_runtime','REVOKE CREATE ON SCHEMA public FROM fitpod_admin_setup_runtime'],
      ['ALTER TABLE public.users OWNER TO fitpod_admin_setup_runtime','ALTER TABLE public.users OWNER TO fitpod_fixture'],
    ]) {
      await db.query(grant);
      await check(false);
      await db.query(revoke);
      await check(true);
    }
    await db.query(localSql('admin_system_lifecycle'));
    await db.query(localSql('admin_dual_approval_preflight'));
    await db.query(localSql('admin_dual_approval'));
    await db.query(localSql('admin_dual_approval_rollback'));
    await db.query(localSql('admin_dual_approval'));
  });
  await assert.rejects(writePool.query('SELECT public.fitpod_change_admin_role(NULL,NULL,NULL,NULL)'), {code:'42501'});
  await assert.rejects(writePool.query('SELECT public.fitpod_admin_setup_actor(NULL,NULL)'), {code:'42501'});
  const {rows:[isolation]} = await writePool.query(`SELECT pg_has_role('neondb_owner','SET') AS owner_set,
    pg_has_role('neondb_owner','USAGE') AS owner_usage, has_database_privilege(current_database(),'CREATE') AS db_create`);
  assert.deepEqual(isolation,{owner_set:false,owner_usage:false,db_create:false});
  const {rows:grantedRoutines} = await writePool.query(`SELECT p.proname FROM pg_proc p
    WHERE p.pronamespace='public'::regnamespace AND EXISTS (
      SELECT FROM aclexplode(p.proacl) a WHERE a.grantee=current_user::regrole AND a.privilege_type='EXECUTE')
    ORDER BY 1`);
  assert.deepEqual(grantedRoutines.map(row=>row.proname),[
    'fitpod_admin_approval_change','fitpod_admin_lifecycle_apply','fitpod_admin_reset_complete','fitpod_admin_reset_delivery',
    'fitpod_admin_setup_authorize','fitpod_admin_setup_complete','fitpod_admin_setup_delivery','fitpod_admin_setup_issue','fitpod_admin_setup_status',
  ]);
  await assert.rejects(writePool.query('SELECT requester_sid FROM public.fitpod_admin_approval'), {code:'42501'});

  const app=express(), server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const host='localhost:'+server.address().port, origin='https://'+host;
  const auth=createStaffAuthorizationConfig(pool,{STAFF_JWT_SIGNING_KEY:randomBytes(32).toString('base64url')});
  const persistent=createAdminPersistentSessions(pool,auth,{
    ADMIN_PERSISTENT_SESSIONS_ENABLED:'true',ADMIN_PERSISTENT_SESSION_PROTOCOL:BROWSER_PROTOCOL,ADMIN_SESSION_ORIGIN:origin,
  });
  app.locals.staffAuthorization=auth;
  app.locals.adminPersistentSessions=persistent;
  const { createAdministratorSetup }=require('../src/modules/staff/services/administratorSetup');
  app.use('/without-delivery',createAdministratorAccountsRouter(pool,{setup:createAdministratorSetup({
    pool:writePool,readPool:pool,origin,lifecycle:true,approvals:true,
  })}));
  let outcome='failed';
  const delivered=[];
  mountAdministratorAccounts(app,pool,{pool:writePool,origin,lifecycle:true,approvals:true,delivery:{
    verified:true,async sendReset(data){delivered.push(data);return outcome;},
  }});
  app.use('/api/admin',createStaffManagementRoutes({pool,origin}).admin);
  const oldSystem=await issueFamilies(pool,ids.system);
  const token=async id=>(await persistent.service.login({userId:id},null,true)).data.accessToken;
  let first=await token(ids.admin);
  let second=await token(ids.second);
  const system=await token(ids.system);
  const root='/api/admin/administrator-accounts';
  async function call(path,bearer=first,body,method=body?'POST':'GET'){
    const response=await fetch('http://'+host+path,{method,headers:{origin,'Content-Type':'application/json',
      ...(bearer && {authorization:'Bearer '+bearer})},body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:response.headers.get('content-type')?.includes('application/json')?(await response.json()).data:null};
  }
  const version=async id=>(await call(root+'/'+id)).data.version;
  async function prepare(target,operation,prefix=root,actor=first){
    const id=require('node:crypto').randomUUID();
    const body={id,target,operation,version:await version(target),reason:operation==='reset'?'Credential recovery':'Access review',password};
    return {id,body,response:await call(prefix+'/approvals',actor,body)};
  }
  const decide=(item,actor=second,action='approve',prefix=root)=>call(prefix+'/approvals/'+item.id+'/'+action,actor,{password});
  assert.equal((await call(root+'/approvals',system)).status,403);
  assert.equal((await call(root+'/approvals',null)).status,401);
  const unavailable=await prepare(ids.second,'suspend');
  assert.equal(unavailable.response.data.code,'ADMIN_APPROVERS_INSUFFICIENT');
  assert.equal((await prepare(ids.admin,'suspend')).response.status,403);
  assert.equal((await call('/api/admin/staff/'+ids.system+'/admin-role',first,{role:'SUPER_ADMIN'},'PUT')).status,404);

  const promotion=await prepare(ids.system,'promote');
  assert.equal(promotion.response.data.state,'pending');
  assert.equal((await call(root+'/approvals',first,promotion.body)).data.id,promotion.id);
  assert.equal((await decide(promotion,first)).status,403);
  await assert.rejects(owner(db=>db.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=ANY($1::uuid[])",
    [[ids.admin,ids.second]])),{code:'23514'});
  await owner(db=>db.query("UPDATE public.users SET account_status='SUSPENDED' WHERE id=$1",[ids.second]));
  assert.ok([401,403].includes((await decide(promotion)).status));
  await owner(db=>db.query("UPDATE public.users SET account_status='ACTIVE' WHERE id=$1",[ids.second]));
  second=await token(ids.second);
  const approvalDetails=(await call(root+'/approvals/'+promotion.id)).data;
  assert.equal(approvalDetails.operation,'promote');
  assert.ok(approvalDetails.targetVersion);
  assert.ok(!Object.keys(approvalDetails).some(key=>/sid|password|digest|authVersion/i.test(key)));
  await pool.query(`CREATE FUNCTION public.fixture_fail_approval() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN IF NEW.action = ''admin.approval_executed'' THEN RAISE EXCEPTION ''fixture audit failure''; END IF; RETURN NEW; END';
    CREATE TRIGGER fixture_fail_approval BEFORE INSERT ON public.fitpod_admin_approval_audit
    FOR EACH ROW EXECUTE FUNCTION public.fixture_fail_approval()`);
  assert.equal((await decide(promotion)).status,503);
  assert.equal((await call(root+'/approvals/'+promotion.id)).data.state,'pending');
  assert.equal((await call(root+'/'+ids.system)).data.role,'SYSTEM_ADMIN');
  assert.ok(await oldSystem[0].service.authorize(ids.system,oldSystem[0].sid,oldSystem[0].exp));
  await pool.query('DROP TRIGGER fixture_fail_approval ON public.fitpod_admin_approval_audit');
  const duplicate=await Promise.all([decide(promotion),decide(promotion)]);
  assert.deepEqual(duplicate.map(result=>result.data.state),['executed','executed']);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM public.fitpod_admin_approval_audit WHERE approval_id=$1 AND action='admin.approval_executed'",[promotion.id])).rows[0].n,1);
  assert.equal((await call(root+'/'+ids.system)).data.role,'SUPER_ADMIN');
  for(const family of oldSystem) assert.equal((await family.service.refresh(family.cookie)).error,'STAFF_SESSION_INVALID');
  let third=await token(ids.system);

  const rejected=await prepare(ids.system,'suspend');
  assert.equal((await decide(rejected,third)).status,403);
  assert.equal((await decide(rejected,second,'reject')).data.state,'rejected');
  const cancelled=await prepare(ids.system,'suspend');
  assert.equal((await decide(cancelled,first,'cancel')).data.state,'cancelled');
  const expired=await prepare(ids.system,'suspend');
  await owner(db=>db.query("UPDATE public.fitpod_admin_approval SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[expired.id]));
  assert.equal((await decide(expired)).data.state,'expired');
  const stale=await prepare(ids.system,'suspend');
  await owner(db=>db.query("UPDATE public.users SET updated_at=clock_timestamp() WHERE id=$1",[ids.system]));
  assert.equal((await decide(stale)).data.state,'invalidated');
  const requesterInvalid=await prepare(ids.system,'suspend');
  await owner(db=>db.query("UPDATE public.staff_sessions SET revoked_at=clock_timestamp(),revocation_reason='operator_revoked' WHERE id=$1",[jwt.decode(first).sid]));
  assert.equal((await decide(requesterInvalid)).data.state,'invalidated');
  first=await token(ids.admin);

  const revoke=await prepare(ids.system,'revoke-sessions');
  assert.equal((await decide(revoke)).data.state,'executed');
  assert.equal((await call(root+'/approvals',third)).status,401);
  third=await token(ids.system);
  const suspend=await prepare(ids.system,'suspend');
  assert.equal((await decide(suspend)).data.state,'executed');
  assert.equal((await call(root+'/'+ids.system)).data.status,'SUSPENDED');
  const reactivate=await prepare(ids.system,'reactivate');
  assert.equal((await decide(reactivate)).data.state,'executed');
  assert.equal((await call(root+'/'+ids.system)).data.status,'ACTIVE');
  assert.equal((await prepare(ids.system,'reset','/without-delivery')).response.status,503);
  const reset=await prepare(ids.system,'reset');
  assert.equal((await decide(reset,second,'approve','/without-delivery')).status,503);
  assert.equal((await call(root+'/'+ids.system)).data.status,'ACTIVE');
  assert.equal((await decide(reset)).data.delivery,'failed');
  assert.equal((await decide(reset)).data.state,'executed');
  assert.equal(delivered.length,1);
  assert.equal((await call(root+'/'+ids.system)).data.status,'SUSPENDED');
  outcome='accepted';
  const reissue=await prepare(ids.system,'reset');
  assert.equal((await decide(reissue)).data.delivery,'accepted');
  const newPassword=randomBytes(24).toString('base64url');
  const complete=index=>call('/api/administrator-setup/reset',null,{
    code:new URL(delivered[index].resetUrl).hash.slice(1),password:newPassword,confirmation:newPassword,
  });
  assert.equal((await complete(0)).status,400);
  assert.equal((await complete(1)).status,204);
  assert.equal((await complete(1)).status,400);
  assert.equal((await call(root+'/'+ids.system)).data.status,'ACTIVE');
  const demote=await prepare(ids.system,'demote');
  assert.equal(demote.response.status,201);
  const demotion=await decide(demote);
  assert.equal(demotion.status,200);
  assert.equal(demotion.data.state,'executed');
  assert.equal((await call(root+'/'+ids.system)).data.role,'SYSTEM_ADMIN');
  assert.deepEqual((await auth.identityRepository.findAdminAccess(ids.system,'SYSTEM_ADMIN')).permissions,[...grants.SYSTEM_ADMIN].sort());
  assert.deepEqual((await auth.identityRepository.findAdminAccess(ids.admin,'SUPER_ADMIN')).permissions,[...grants.SUPER_ADMIN].sort());
  assert.equal(await auth.identityRepository.findEligibleStaff(ids.customer),null);
  assert.ok(await auth.identityRepository.findStaffCredentials(emails.combined,['CAFE_STAFF']));
  assert.ok((await call(root+'/'+ids.system+'/audit')).data.items.some(event=>event.action==='admin.approval_executed'));
  const { createStaffPortalService }=require('../src/modules/staff/services/staffPortalService');
  const staffLogin=await createStaffPortalService(pool).login({email:emails.combined,password});
  assert.equal(staffLogin.status,200);
  await pool.query('INSERT INTO public.customer_profiles(user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',[ids.customer]);
  const customerAuth=require('../src/modules/customer-identity/services/authService');
  const sharedPool=require('../src/shared/db/db');
  const redirect=t.mock.method(sharedPool,'query',pool.query.bind(pool));
  const originalSecret=process.env.JWT_SECRET;
  try {
    process.env.JWT_SECRET=randomBytes(32).toString('base64url');
    const customer=await customerAuth.login({ email:emails.customer,password,customerOnly:true });
    assert.equal(customer.user.id,ids.customer);
    assert.equal(customer.user.userType,'CUSTOMER');
    assert.equal((await call(root+'/approvals',customer.token)).status,401);
  } finally {
    redirect.mock.restore();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET=originalSecret;
  }
  await assert.rejects(owner(db=>db.query(localSql('admin_dual_approval_rollback'))),/Approval records exist/);
});


// Existing role/migration fixture; no production credentials or external breach API.
test('only Super Admin can reset operational Staff credentials; reset revokes sessions and setup is single-use', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  const app = express();
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://localhost:' + server.address().port;
  app.locals.staffAuthorization = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  const next = (_req,_res,forward) => forward();
  app.use('/api',createStaffAuthRouter(next,next));
  const management = createStaffManagementRoutes({pool,origin,checkCompromised:async()=>false});
  app.use('/api/admin',management.admin);
  const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
  app.use('/api/staff',createOperationalStaffRouter({pool,origin,setup:management.setup}));
  async function request(path, { token, cookie, body, from=origin } = {}) {
    const response = await fetch(origin + '/api/' + path,{method:body?'POST':'GET',
      headers:{origin:from,'X-FitPod-Operational-Staff':'v1',
        ...(body && {'Content-Type':'application/json'}),...(token && {authorization:'Bearer '+token}),
        ...(cookie && {cookie})},body:body&&JSON.stringify(body)});
    const data = response.headers.get('content-type')?.includes('json') ? (await response.json()).data : null;
    return {status:response.status,data,cookie:response.headers.get('set-cookie')?.split(';',1)[0]};
  }
  const loginAdmin = async name => (await request('admin/auth/login',{body:{email:emails[name],password}})).data.accessToken;
  const legacy = await loginAdmin('admin');
  const path = 'admin/staff/' + ids.editor;
  const initial = (await request(path,{token:legacy})).data;
  const input = {version:initial.version,reason:'Credential recovery'};
  assert.equal((await request(path+'/password-reset',{token:legacy,body:input})).status,403);
  await migrate([ids.admin,ids.second],[ids.system]);
  const token = await loginAdmin('admin');
  const system = await loginAdmin('system');
  const detail = (await request(path,{token})).data;
  assert.ok(detail && !detail.protected && !detail.setupPending);
  const body = {...input,version:detail.version};
  const staffLogin = value => request('staff/auth/login',{body:{email:emails.editor,password:value}});
  const prior = await staffLogin(password);
  assert.equal(prior.status,200);
  assert.equal((await request(path+'/password-reset',{body})).status,401);
  assert.equal((await request(path+'/password-reset',{token:system,body})).status,403);
  assert.equal((await request(path+'/password-reset',{token,body,from:'https://other.invalid'})).status,403);
  assert.equal((await request(path+'/password-reset',{token,body:{...body,reason:'unapproved'}})).status,400);
  assert.equal((await request(path+'/password-reset',{token,body:{...body,version:'stale'}})).status,409);
  assert.equal((await request('admin/staff/'+ids.system+'/password-reset',{token,body})).status,403);
  const results = await Promise.all([request(path+'/password-reset',{token,body}),request(path+'/password-reset',{token,body})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const issued = results.find(r=>r.status===200).data;
  assert.match(issued.code,/^[\w-]{43}$/);
  assert.equal((await staffLogin(password)).status,401);
  assert.equal((await request('staff/auth/me',{cookie:prior.cookie})).status,401);
  const after = (await request(path,{token})).data;
  assert.equal(after.setupPending,true);
  assert.deepEqual(after.roles,detail.roles);
  assert.deepEqual(after.permissions,detail.permissions);
  const { rows: audit } = await pool.query("SELECT actor_id,target_id,after_values FROM public.staff_management_audit WHERE action='staff.password_reset_issued'");
  assert.equal(audit.length,1);
  assert.equal(audit[0].actor_id,ids.admin);
  assert.equal(audit[0].target_id,ids.editor);
  assert.ok(!JSON.stringify(audit).includes(issued.code));
  const newPassword = randomBytes(18).toString('base64url');
  const setup = {code:issued.code,password:newPassword,confirmation:newPassword};
  assert.deepEqual((await Promise.all([request('staff/auth/setup',{body:setup}),request('staff/auth/setup',{body:setup})]))
    .map(r=>r.status).sort(),[204,400]);
  assert.equal((await staffLogin(newPassword)).status,200);
  assert.equal((await staffLogin(password)).status,401);
});

test('Super Admin self-password change is own-account only, revokes every session and preserves audit on rollback', { skip: !pgBin }, async t => {
  const { pool, ids, emails, password, migrate } = await fixture(t);
  await migrate([ids.admin, ids.second], [ids.system]);
  const writer = await installSystemSetup(pool, { creatorMembership: true });
  const localSql = name => sql(name).replace("current_database()<>'fitpod_db'", "current_database()<>'postgres'");
  const owner = async (branch, work) => {
    const db = await pool.connect();
    try {
      await db.query('SET SESSION AUTHORIZATION neondb_owner');
      await db.query("SELECT set_config('neon.branch_id',$1,false)", [branch]);
      return await work(db);
    } finally {
      await db.query('ROLLBACK; RESET SESSION AUTHORIZATION; RESET neon.branch_id');
      db.release();
    }
  };
  await owner('br-late-frost-aowmpi1h', async db => {
    await db.query(localSql('proposals/admin_system_lifecycle.sql'));
    await db.query(localSql('proposals/admin_dual_approval.sql'));
    await assert.rejects(db.query(localSql('production/admin/90_admin_self_password.sql')), /Wrong production target/);
  });
  await owner('br-green-sunset-ao1gag58', db => db.query(localSql('production/admin/90_admin_self_password.sql')));

  const app = express(), server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const host = 'localhost:' + server.address().port, origin = 'https://' + host;
  const auth = createStaffAuthorizationConfig(pool, { STAFF_JWT_SIGNING_KEY: randomBytes(32).toString('base64url') });
  const persistent = createAdminPersistentSessions(pool, auth, {
    ADMIN_PERSISTENT_SESSIONS_ENABLED:'true', ADMIN_SESSION_ORIGIN:origin, ADMIN_PERSISTENT_SESSION_PROTOCOL:BROWSER_PROTOCOL,
  });
  app.locals.staffAuthorization = auth;
  app.locals.adminPersistentSessions = persistent;
  mountAdministratorAccounts(app, pool, { pool: writer, origin, lifecycle: true, approvals: true });

  const token = async id => (await persistent.service.login({ userId: id }, null, true)).data.accessToken;
  const first = await token(ids.admin), second = await token(ids.second), system = await token(ids.system);
  const families = await issueFamilies(pool, ids.admin);
  const { sid: firstSid } = jwt.decode(first);
  const root = '/api/admin/administrator-accounts';
  const nextPassword = 'T7!Qw4#n';
  const body = { currentPassword: password, newPassword: nextPassword, confirmation: nextPassword };
  async function call(path, bearer, data, requestOrigin = origin) {
    const response = await fetch('http://' + host + root + path, {
      method: data ? 'POST' : 'GET', headers: { origin: requestOrigin, 'Content-Type': 'application/json',
        ...(bearer && { authorization: 'Bearer ' + bearer }) }, body: data ? JSON.stringify(data) : undefined,
    });
    return { status: response.status, data: response.headers.get('content-type')?.includes('application/json') ? (await response.json()).data : null };
  }
  assert.deepEqual(await call('/self/password-capability', first), { status: 200, data: { enabled: true } });
  assert.ok([401,403].includes((await call('/self/password', null, body)).status));
  assert.equal((await call('/self/password', system, body)).status, 403);
  assert.equal((await call('/self/password', first, body, 'https://wrong.example.invalid')).status, 403);
  assert.equal((await call('/self/password', first, { ...body, newPassword:'Abcd!23', confirmation:'Abcd!23' })).status, 400);
  assert.equal((await call('/self/password', first, { ...body, currentPassword:'incorrect' })).status, 400);
  assert.equal((await call('/self/password', first, { ...body, target:ids.second })).status, 400);

  const hashes = async () => (await pool.query('SELECT id,password_hash FROM public.users ORDER BY id')).rows;
  const before = await hashes();
  const bcrypt = require('bcryptjs');
  const oldHash = before.find(row => row.id === ids.admin).password_hash;
  const proposed = await bcrypt.hash('Fixture-concurrent-password!', 10);
  const intent = { operation: 'change-own-password', verifierDigest: createHash('sha256').update(proposed).digest('hex') };
  const { rows: [{ proof }] } = await writer.query('SELECT public.fitpod_admin_setup_authorize($1,$2,$3,$4) AS proof', [ids.admin,firstSid,oldHash,intent]);
  assert.ok(proof);
  const apply = (actor, sid, verifier) => writer.query('SELECT public.fitpod_admin_change_own_password($1,$2,$3,$4) AS changed', [actor,sid,proof,verifier]);
  assert.equal((await apply(ids.second,firstSid,proposed)).rows[0].changed, false);
  assert.equal((await apply(ids.admin,firstSid,await bcrypt.hash('Fixture-wrong-replacement!',10))).rows[0].changed, false);
  assert.deepEqual(await hashes(), before);
  assert.equal((await call('/self/password', first, body)).status, 204);
  assert.equal((await apply(ids.admin,firstSid,proposed)).rows[0].changed, false);

  const after = await hashes();
  assert.deepEqual(after.filter(row => row.id !== ids.admin), before.filter(row => row.id !== ids.admin));
  assert.equal(await bcrypt.compare(nextPassword, after.find(row => row.id === ids.admin).password_hash), true);
  assert.equal(await bcrypt.compare(password, after.find(row => row.id === ids.admin).password_hash), false);
  for (const family of families) {
    assert.equal(await family.service.authorize(family.userId,family.sid,family.exp), null);
    assert.equal((await family.service.refresh(family.cookie)).error, 'STAFF_SESSION_INVALID');
  }
  assert.ok([401,403].includes((await call('/self/password-capability', first)).status));
  assert.equal((await call('/self/password-capability', second)).status, 200);

  const login = require('../src/modules/staff/services/staffLoginService').createStaffLoginService();
  const credentials = value => login({ email:emails.admin, password:value }, { audience:'fitpod-admin', role:'SUPER_ADMIN' }, auth,
    principal => persistent.service.login(principal, null, true));
  assert.equal(await credentials(password), null);
  const fresh = await credentials(nextPassword);
  assert.ok(fresh?.data?.accessToken);
  const audit = await call('/' + ids.admin + '/audit?action=admin.password_changed', fresh.data.accessToken);
  assert.equal(audit.status, 200);
  assert.equal(audit.data.items.length, 1);
  assert.equal(audit.data.items[0].actorId, ids.admin);
  assert.ok(!JSON.stringify(audit).includes(nextPassword));
  await owner('br-green-sunset-ao1gag58', db => db.query(localSql('production/admin/rollback/90_admin_self_password.sql')));
  assert.equal((await call('/self/password-capability', fresh.data.accessToken)).data.enabled, false);
  assert.deepEqual(await hashes(), after);
  assert.equal((await call('/' + ids.admin + '/audit?action=admin.password_changed', fresh.data.accessToken)).data.items.length, 1);
});
