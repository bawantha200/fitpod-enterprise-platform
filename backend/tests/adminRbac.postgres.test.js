const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');
const test = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pgBin } = require('./fixtures/staffSessionPostgres');
const { startOperationalStaffFixture } = require('./fixtures/operationalStaffFixture');
const { createStaffAuthorizationConfig } = require('../src/modules/staff/config/staffAuthorizationConfig');
const { createAdminPersistentSessions } = require('../src/modules/staff/config/adminPersistentSessions');
const { BROWSER_PROTOCOL, TAB_PROTOCOL, browserRefreshDigest } = require('../src/modules/staff/config/adminSessionProtocol');
const { MAX_TOKEN_LIFETIME } = require('../src/modules/staff/services/sessionVerification');
const { createStaffAuthRouter } = require('../src/modules/staff/routes/staffAuthRoutes');
const { createAdminMonitoringRouter } = require('../src/modules/staff/routes/adminMonitoringRoutes');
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
    return { status: response.status, data: response.status === 204 ? null : (await response.json()).data };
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
  const session = await persistent.service.login({ userId:ids.system }, null, true);
  assert.equal(jwt.verify(session.data.accessToken,auth.signingKey).role,'SYSTEM_ADMIN');
  const cookie = { tabSelector:session.data.tabSelector, digest:createHash('sha256').update(session.raw).digest() };
  const refreshed = await persistent.service.refresh(cookie);
  assert.equal(refreshed.data.user.role,'SYSTEM_ADMIN');
  cookie.digest = createHash('sha256').update(refreshed.raw).digest();
  assert.equal((await request(target,superAdmin.accessToken,body,'PUT')).status,204);
  assert.equal((await request('monitoring/health',token)).status,403);
  assert.equal((await persistent.service.refresh(cookie)).error,'STAFF_SESSION_INVALID');
  assert.equal(await persistent.service.authorize(ids.system,jwt.decode(session.data.accessToken).sid,jwt.decode(session.data.accessToken).exp),null);
  const changed = (await pool.query('SELECT updated_at::text AS version FROM public.users WHERE id=$1',[ids.system])).rows[0].version;
  assert.equal((await request(target,superAdmin.accessToken,{ role:'SYSTEM_ADMIN',version:changed },'PUT')).status,204);
  assert.equal((await request('monitoring/health',token)).status,403);
  await pool.query("UPDATE public.staff_management_admin_guard SET admin_cutover_at=clock_timestamp()-interval '15 minutes'");
  await assert.rejects(pool.query(rollback), /Protected accounts changed/);
  await pool.query('ROLLBACK');
  auth.identityRepository.findAdminAccess = async () => { throw new Error('unavailable'); };
  assert.equal((await request('roles',superAdmin.accessToken)).status,503);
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
