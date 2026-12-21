const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { BROWSER_PROTOCOL, browserRefreshDigest } = require('../src/modules/staff/config/adminSessionProtocol');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
const { createStaffSessionRepository } = require('../src/modules/staff/repositories/staffSessionRepository');
const { createStaffPersistentSessionService } = require('../src/modules/staff/services/staffPersistentSessionService');

const read = path => readFileSync(join(__dirname, path), 'utf8');
const migration = read('../database/migrations/20261216_expand_staff_rbac.sql');
const rollback = read('../database/rollbacks/20261216_expand_staff_rbac.sql');
const parity = read('../database/checks/staff_rbac_legacy_parity.sql');
const catalogue = JSON.parse(read('../database/catalogues/staff-rbac.proposed.json'));
const options = { skip: !pgBin && 'Set FITPOD_STAFF_SESSION_PG_BIN to local PostgreSQL binaries', timeout: 90_000 };

async function initialize(pool) {
  await pool.query(read('fixtures/rbacLegacyIdentity.sql'));
  await pool.query(read('../database/migrations/20261206_create_revoked_auth_sessions.sql'));
  await pool.query(read('../database/migrations/20261212_create_staff_session_tables.sql'));
}

async function runScript(pool, sql) {
  const client = await pool.connect();
  try {
    return await client.query(sql);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function seed(pool) {
  const roles = { admin: randomUUID(), cafe: randomUUID() };
  const passwordHash = await bcrypt.hash('disposable fixture password', 4);
  await pool.query("INSERT INTO public.roles (id, name, description) VALUES ($1, 'ADMIN', 'Existing Admin'), ($2, 'CAFE_STAFF', 'Existing Cafe')",
    [roles.admin, roles.cafe]);
  const rows = [
    ['admin', 'STAFF', 'ACTIVE', null, roles.admin],
    ['suspended', 'STAFF', 'SUSPENDED', null, roles.admin],
    ['deactivated', 'STAFF', 'DEACTIVATED', null, roles.admin],
    ['deleted', 'STAFF', 'ACTIVE', new Date(), roles.admin],
    ['cafe', 'STAFF', 'ACTIVE', null, roles.cafe],
    ['customer', 'CUSTOMER', 'ACTIVE', null, null],
    ['unprofiled', 'STAFF', 'ACTIVE', null, null],
  ];
  const users = {};
  for (const [name, type, status, deletedAt, role] of rows) {
    const user = randomUUID();
    const profile = randomUUID();
    await pool.query(`INSERT INTO public.users (id, name, email, password_hash, user_type, account_status, deleted_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`, [user, name, name + '@example.invalid', passwordHash, type, status, deletedAt]);
    if (role) {
      await pool.query('INSERT INTO public.staff_profiles (id,user_id,role_id,employee_code) VALUES ($1,$2,$3,$4)',
        [profile, user, role, name]);
    } else if (type === 'CUSTOMER') {
      await pool.query('INSERT INTO public.customer_profiles (id,user_id) VALUES ($1,$2)', [profile, user]);
    }
    users[name] = { user, profile, role };
  }
  return { roles, users, passwordHash };
}

async function identitySnapshot(pool) {
  return Promise.all([
    pool.query('SELECT id,user_type,account_status,deleted_at FROM public.users ORDER BY id'),
    pool.query('SELECT id,user_id FROM public.customer_profiles ORDER BY id'),
    pool.query('SELECT id,user_id,role_id,employee_code FROM public.staff_profiles ORDER BY id'),
    pool.query('SELECT id,name,description,created_at FROM public.roles ORDER BY id'),
  ]).then(results => results.map(result => result.rows));
}

const emptyExpansion = async pool => {
  const { rows: [state] } = await pool.query(`SELECT to_regclass('public.staff_roles') AS staff_roles,
    to_regclass('public.role_permissions') AS role_permissions, to_regclass('public.permissions') AS permissions,
    EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attname='code' AND NOT attisdropped) AS role_code`);
  assert.deepEqual(state, { staff_roles: null, role_permissions: null, permissions: null, role_code: false });
};

test('review catalogue separates protected capabilities and only proposes operational defaults', () => {
  assert.equal(catalogue.status, 'proposal_only');
  const byCode = new Map(catalogue.permissions.map(entry => [entry.code, entry]));
  assert.equal(byCode.size, catalogue.permissions.length);
  for (const entry of catalogue.permissions) {
    assert.match(entry.code, /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
    assert.equal(entry.module, entry.code.split('.')[0]);
    assert.ok(['operational', 'protected_admin'].includes(entry.classification));
    assert.ok(['implemented', 'reserved'].includes(entry.api_status));
    assert.equal(entry.is_operationally_assignable, entry.classification === 'operational');
  }
  assert.deepEqual(catalogue.proposed_default_roles.map(role => role.code), ['CAFE_OPERATOR', 'INVENTORY_OPERATOR']);
  for (const { permissions } of catalogue.proposed_default_roles) {
    assert.equal(new Set(permissions).size, permissions.length);
    for (const code of permissions) assert.equal(byCode.get(code)?.is_operationally_assignable, true, code);
  }
});

test('Phase 02 rehearsal preserves identities, legacy eligibility and an existing Admin browser family', options, async t => {
  const pool = await startFixtureDatabase(t, { initialize });
  await emptyExpansion(pool);
  const { rows: [location] } = await pool.query(`SELECT host(inet_server_addr()) AS address,
    current_setting('server_version') AS version`);
  assert.equal(location.address, '127.0.0.1');
  t.diagnostic('Verified loopback PostgreSQL ' + location.version + ' with a newly initialized fixture data directory.');

  const { roles, users, passwordHash } = await seed(pool);
  const original = await identitySnapshot(pool);
  const identity = createStaffIdentityRepository(pool.query.bind(pool));
  const sessions = createStaffPersistentSessionService(createStaffSessionRepository(pool), randomBytes(32), BROWSER_PROTOCOL);
  const existing = await sessions.login({ userId: users.admin.user, matchedPasswordHash: passwordHash }, null, true);
  assert.equal(existing.data.user.role, 'ADMIN');
  const cookie = { digest: browserRefreshDigest(existing.raw) };
  const readTiming = async () => (await sessions.status(cookie)).idle_expires_at;
  const deadline = await readTiming();

  await t.test('a late migration failure rolls back earlier DDL and backfill', async () => {
    // The last CREATE TABLE fails after the earlier backfill has executed.
    await pool.query('CREATE TABLE public.role_permissions (sentinel int)');
    try {
      await assert.rejects(runScript(pool, migration), { code: '42P07' });
      assert.deepEqual(await identitySnapshot(pool), original);
      assert.deepEqual((await pool.query('SELECT sentinel FROM public.role_permissions')).rows, []);
      const { rows: [state] } = await pool.query(`SELECT to_regclass('public.staff_roles') AS staff_roles,
        to_regclass('public.permissions') AS permissions,
        EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attname='code' AND NOT attisdropped) AS role_code`);
      assert.deepEqual(state, { staff_roles: null, permissions: null, role_code: false });
    } finally {
      await pool.query('DROP TABLE public.role_permissions');
    }
  });

  await runScript(pool, migration);
  assert.deepEqual(await identitySnapshot(pool), original);
  const { rows: assignments } = await pool.query('SELECT staff_profile_id,role_id,assigned_by,assigned_at FROM public.staff_roles');
  assert.equal(assignments.length, 5);
  for (const [name, row] of Object.entries(users).filter(([, row]) => row.role)) {
    const assigned = assignments.find(entry => entry.staff_profile_id === row.profile);
    assert.equal(assigned?.role_id, row.role, name);
    assert.equal(assigned.assigned_by, null, name);
    assert.ok(assigned.assigned_at instanceof Date, name);
  }
  const { rows: roleMetadata } = await pool.query('SELECT name,code,is_system,is_active FROM public.roles ORDER BY name');
  assert.deepEqual(roleMetadata, [
    { name: 'ADMIN', code: 'ADMIN', is_system: true, is_active: true },
    { name: 'CAFE_STAFF', code: 'CAFE_STAFF', is_system: false, is_active: true },
  ]);
  const { rows: [counts] } = await pool.query(`SELECT
    (SELECT count(*)::int FROM public.permissions) AS permissions,
    (SELECT count(*)::int FROM public.role_permissions) AS grants`);
  assert.deepEqual(counts, { permissions: 0, grants: 0 });

  const parityBefore = (await pool.query(parity)).rows[0];
  assert.deepEqual(parityBefore, {
    legacy_assignments: '5', new_assignments: '5', missing_assignments: '0', extra_assignments: '0',
    legacy_eligible_admins: '1', new_eligible_admins: '1', missing_eligible_admins: '0', extra_eligible_admins: '0',
  });
  t.diagnostic('RBAC parity: ' + JSON.stringify(parityBefore));
  assert.equal((await identity.findEligibleStaff(users.admin.user)).role, 'ADMIN');
  assert.equal((await identity.findEligibleStaff(users.cafe.user)).role, 'CAFE_STAFF');
  assert.equal(await identity.findEligibleStaff(users.suspended.user), null);
  assert.equal(await identity.findEligibleStaff(users.deactivated.user), null);
  assert.equal(await identity.findEligibleStaff(users.deleted.user), null);
  assert.equal(await identity.findEligibleStaff(users.customer.user), null);
  assert.equal(await identity.findEligibleStaff(users.unprofiled.user), null);
  assert.deepEqual(await readTiming(), deadline);

  const insertAssignment = (profile, role, actor = null) => pool.query(
    'INSERT INTO public.staff_roles (staff_profile_id,role_id,assigned_by) VALUES ($1,$2,$3)', [profile, role, actor]);
  await assert.rejects(insertAssignment(users.admin.profile, roles.admin), { code: '23505' });
  await assert.rejects(insertAssignment(randomUUID(), roles.admin), { code: '23503' });
  await assert.rejects(insertAssignment(users.admin.profile, randomUUID()), { code: '23503' });
  await assert.rejects(insertAssignment(users.admin.profile, roles.cafe, randomUUID()), { code: '23503' });
  await assert.rejects(pool.query('UPDATE public.staff_profiles SET role_id = NULL WHERE id=$1', [users.admin.profile]), { code: '23502' });
  await assert.rejects(pool.query("INSERT INTO public.roles (name,code) VALUES ('CAFE_OPERATOR','CAFE_OPERATOR')"), { code: '23514' });
  await assert.rejects(pool.query("UPDATE public.roles SET code='CAFE_STAFF' WHERE id=$1", [roles.admin]), { code: '23514' });
  await assert.rejects(pool.query("UPDATE public.roles SET is_system=false WHERE id=$1", [roles.admin]), { code: '23514' });
  const probe = await pool.connect();
  try {
    // Isolate the code-uniqueness test from the old name enumeration.
    await probe.query('BEGIN; ALTER TABLE public.roles DROP CONSTRAINT roles_name_check');
    await assert.rejects(probe.query("INSERT INTO public.roles (name,code) VALUES ('Fixture role','CAFE_STAFF')"),
      { code: '23505', constraint: 'roles_code_key' });
  } finally {
    await probe.query('ROLLBACK');
    probe.release();
  }
  await assert.rejects(pool.query("INSERT INTO public.roles (name,code) VALUES ('Fixture role','FIXTURE')"), { code: '23514' });

  const insertPermission = () => pool.query(`INSERT INTO public.permissions (code,display_name,module,description)
    VALUES ('cafe.orders.read','Read orders','cafe','Fixture-only permission') RETURNING id,is_operationally_assignable`);
  const { rows: [permission] } = await insertPermission();
  assert.equal(permission.is_operationally_assignable, false);
  await assert.rejects(insertPermission(), { code: '23505' });
  const grant = (role, id) => pool.query('INSERT INTO public.role_permissions VALUES ($1,$2)', [role, id]);
  await assert.rejects(grant(randomUUID(), permission.id), { code: '23503' });
  await assert.rejects(grant(roles.cafe, randomUUID()), { code: '23503' });
  await grant(roles.cafe, permission.id); // Synthetic integrity probe in the verified fixture only.
  await assert.rejects(grant(roles.cafe, permission.id), { code: '23505' });
  await assert.rejects(pool.query('DELETE FROM public.permissions WHERE id=$1', [permission.id]),
    { constraint: 'role_permissions_permission_id_fkey' });
  await assert.rejects(runScript(pool, rollback), /reconcile before rollback/);
  await pool.query('DELETE FROM public.role_permissions WHERE permission_id=$1', [permission.id]);
  await pool.query('DELETE FROM public.permissions WHERE id=$1', [permission.id]);

  // A deliberately inserted mismatch must be visible without changing legacy authorization.
  await insertAssignment(users.cafe.profile, roles.admin);
  const { rows: [drift] } = await pool.query(parity);
  assert.equal(drift.extra_assignments, '1');
  assert.equal(drift.extra_eligible_admins, '1');
  assert.equal((await identity.findEligibleStaff(users.cafe.user)).role, 'CAFE_STAFF');
  await assert.rejects(runScript(pool, rollback), /reconcile before rollback/);
  await pool.query('DELETE FROM public.staff_roles WHERE staff_profile_id=$1 AND role_id=$2', [users.cafe.profile, roles.admin]);
  assert.deepEqual((await pool.query(parity)).rows[0], parityBefore);

  await runScript(pool, rollback);
  await emptyExpansion(pool);
  assert.deepEqual(await identitySnapshot(pool), original);
  assert.deepEqual(await readTiming(), deadline);
  const refreshed = await sessions.refresh(cookie, undefined, existing.data.sessionRef);
  assert.equal(refreshed.data.sessionRef, existing.data.sessionRef);
  assert.equal(refreshed.data.user.role, 'ADMIN');
});
