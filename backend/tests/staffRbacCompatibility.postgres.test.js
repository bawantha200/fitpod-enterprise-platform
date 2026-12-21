const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { provisionStaff } = require('../src/modules/staff/services/staffProvisioning');
const { createStaffRbacRepository } = require('../src/modules/staff/repositories/staffRbacRepository');
const { createStaffRbacService, reconcileLegacyStaffRoles } = require('../src/modules/staff/services/staffRbac');
const { createStaffIdentityRepository } = require('../src/modules/staff/repositories/staffIdentityRepository');
const { readRoleCompatibility } = require('../scripts/provision-staff.cjs');

const read = path => readFileSync(join(__dirname, path), 'utf8');
const options = { skip: !pgBin && 'Set FITPOD_STAFF_SESSION_PG_BIN to local PostgreSQL binaries', timeout: 90_000 };
const compatibility = { roleCompatibility: true };
const input = (key, role = 'CAFE_STAFF') => ({
  name: 'Fixture Operator', email: key + '@example.invalid', employeeCode: key, role,
  password: 'synthetic independent password only', confirmPassword: 'synthetic independent password only',
});

function assertParity(parity, assignments, admins) {
  for (const name of ['legacy_assignments', 'new_assignments']) assert.equal(Number(parity[name]), assignments, name);
  for (const name of ['legacy_eligible_admins', 'new_eligible_admins']) assert.equal(Number(parity[name]), admins, name);
  for (const name of ['missing_assignments', 'extra_assignments', 'missing_eligible_admins', 'extra_eligible_admins']) {
    assert.equal(Number(parity[name]), 0, name);
  }
}

async function exerciseOperationalResolution(pool, accounts, legacyRole) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Fixture-only operational roles. The expansion's live enumeration stays intact.
    await client.query('ALTER TABLE public.roles DROP CONSTRAINT roles_name_check');
    const { rows: roles } = await client.query(`INSERT INTO public.roles (code,name,is_active,deactivated_at)
      VALUES ('CAFE_OPERATOR','Cafe operator',true,NULL), ('INVENTORY_OPERATOR','Inventory operator',true,NULL),
             ('INACTIVE_OPERATOR','Inactive operator',false,now()) RETURNING id,code`);
    const roleIds = Object.fromEntries(roles.map(row => [row.code, row.id]));
    const { rows: permissions } = await client.query(`INSERT INTO public.permissions
        (code, display_name, module, description, is_operationally_assignable, is_active, deactivated_at)
      VALUES ('cafe.menu.read','Read menu','cafe','Fixture',true,true,NULL),
             ('inventory.stock.read','Read stock','inventory','Fixture',true,true,NULL),
             ('inventory.stock.update','Update stock','inventory','Fixture',true,false,now()),
             ('admin.roles.manage','Manage roles','admin','Fixture',false,true,NULL),
             ('inventory.waste.read','Read waste','inventory','Fixture',true,true,NULL)
      RETURNING id,code`);
    const ids = Object.fromEntries(permissions.map(row => [row.code, row.id]));
    for (const [role, code] of [
      [roleIds.CAFE_OPERATOR, 'cafe.menu.read'], [roleIds.INVENTORY_OPERATOR, 'cafe.menu.read'],
      [roleIds.INVENTORY_OPERATOR, 'inventory.stock.read'], [roleIds.INVENTORY_OPERATOR, 'inventory.stock.update'],
      [roleIds.INVENTORY_OPERATOR, 'admin.roles.manage'], [roleIds.INACTIVE_OPERATOR, 'inventory.waste.read'],
      [legacyRole, 'inventory.waste.read'],
    ]) await client.query('INSERT INTO public.role_permissions VALUES ($1,$2)', [role, ids[code]]);
    for (const role of roles) {
      await client.query('INSERT INTO public.staff_roles (staff_profile_id,role_id) VALUES ($1,$2)', [accounts.cafe.profile, role.id]);
    }

    const service = createStaffRbacService(client);
    const repository = createStaffRbacRepository(client);
    assert.equal((await repository.findActiveRole('INVENTORY_OPERATOR')).id, roleIds.INVENTORY_OPERATOR);
    assert.equal(await repository.findActiveRole('INACTIVE_OPERATOR'), null);
    assert.equal((await repository.listPermissions()).length, 5);
    assert.equal((await repository.listRolePermissions(roleIds.INVENTORY_OPERATOR)).length, 4);
    assert.deepEqual(await service.resolveOperationalAccess(accounts.cafe.id), {
      staffProfileId: accounts.cafe.profile, permissions: ['cafe.menu.read', 'inventory.stock.read'],
    });
    assert.deepEqual(await service.resolveOperationalAccess(accounts.admin.id), { staffProfileId: accounts.admin.profile, permissions: [] });
    assert.equal(await service.resolveOperationalAccess(randomUUID()), null);
    await assert.rejects(service.resolveOperationalAccess('invalid'), /UUID/);
    for (const status of ['SUSPENDED', 'DEACTIVATED']) {
      await client.query('UPDATE public.users SET account_status=$2 WHERE id=$1', [accounts.cafe.id, status]);
      assert.equal(await service.resolveOperationalAccess(accounts.cafe.id), null);
    }
    await client.query("UPDATE public.users SET account_status='ACTIVE', deleted_at=now() WHERE id=$1", [accounts.cafe.id]);
    assert.equal(await service.resolveOperationalAccess(accounts.cafe.id), null);
    await client.query("UPDATE public.users SET user_type='CUSTOMER', deleted_at=NULL WHERE id=$1", [accounts.cafe.id]);
    assert.equal(await service.resolveOperationalAccess(accounts.cafe.id), null);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

test('CLI compatibility is explicit and defaults to the legacy writer', () => {
  assert.equal(readRoleCompatibility(undefined), false);
  assert.equal(readRoleCompatibility('false'), false);
  assert.equal(readRoleCompatibility('true'), true);
  assert.throws(() => readRoleCompatibility('enabled'), /true or false/);
});

test('compatibility provisioning, reconciliation and operational reads on verified disposable PostgreSQL', options, async t => {
  const pool = await startFixtureDatabase(t, { initialize: client => client.query(read('fixtures/rbacLegacyIdentity.sql')) });
  const service = createStaffRbacService(pool);
  const repository = createStaffRbacRepository(pool);
  const { rows: [server] } = await pool.query("SELECT current_setting('server_version') AS version");
  t.diagnostic('Verified loopback PostgreSQL ' + server.version + ' with a newly initialized data directory.');
  const { rows: [adminRole, cafeRole] } = await pool.query(`INSERT INTO public.roles (name)
    VALUES ('ADMIN'), ('CAFE_STAFF') RETURNING id,name`);

  await assert.rejects(provisionStaff(pool, input('premature'), compatibility), /must match/);
  const admin = await provisionStaff(pool, input('first-admin', 'ADMIN'));
  const cafe = await provisionStaff(pool, input('first-cafe'));
  for (const account of [admin, cafe]) {
    const { rows: [profile] } = await pool.query('SELECT id FROM public.staff_profiles WHERE user_id=$1', [account.id]);
    account.profile = profile.id;
  }
  await pool.query(read('../database/migrations/20261216_expand_staff_rbac.sql'));
  assertParity(await service.readAssignmentParity(), 2, 1);
  assert.equal((await repository.listAssignments(admin.profile))[0].assigned_by, null);
  await assert.rejects(provisionStaff(pool, input('legacy-blocked')), /must match/);
  await assert.rejects(provisionStaff(pool, input('unsupported', 'CAFE_OPERATOR'), compatibility), /Select ADMIN or CAFE_STAFF/);

  const added = await provisionStaff(pool, input('attributed'), { ...compatibility, assignedBy: admin.id });
  const { staffProfileId: addedProfile } = await service.resolveOperationalAccess(added.id);
  const assigned = await repository.listAssignments(addedProfile);
  assert.equal(assigned[0].assigned_by, admin.id);
  assert.equal(assigned[0].role_id, cafeRole.id);
  const additionalAdmin = await provisionStaff(pool, input('second-admin', 'ADMIN'), compatibility);
  const identity = createStaffIdentityRepository(pool.query.bind(pool));
  assert.equal((await identity.findEligibleStaff(admin.id)).role, 'ADMIN');
  assert.equal((await identity.findEligibleStaff(additionalAdmin.id)).role, 'ADMIN');
  assert.equal((await identity.findEligibleStaff(cafe.id)).role, 'CAFE_STAFF');
  assertParity(await service.readAssignmentParity(), 4, 2);

  await assert.rejects(provisionStaff(pool, input('bad-actor'), { ...compatibility, assignedBy: randomUUID() }), /could not be confirmed/);
  const { rows: [leaks] } = await pool.query(`SELECT count(*)::int AS count FROM public.users
    WHERE email IN ('premature@example.invalid','legacy-blocked@example.invalid','bad-actor@example.invalid')`);
  assert.equal(leaks.count, 0);
  const concurrent = await Promise.allSettled([
    provisionStaff(pool, input('concurrent'), compatibility),
    provisionStaff(pool, input('concurrent'), compatibility),
    provisionStaff(pool, input('other-concurrent'), compatibility),
    reconcileLegacyStaffRoles(pool),
  ]);
  assert.equal(concurrent.slice(0, 2).filter(result => result.status === 'fulfilled').length, 1);
  assert.match(concurrent.slice(0, 2).find(result => result.status === 'rejected').reason.message, /email is already in use/);
  assert.equal(concurrent[2].status, 'fulfilled');
  assert.equal(concurrent[3].status, 'fulfilled');
  assertParity(await service.readAssignmentParity(), 6, 2);
  await assert.rejects(pool.query('INSERT INTO public.staff_roles (staff_profile_id,role_id) VALUES ($1,$2)',
    [addedProfile, cafeRole.id]), { code: '23505' });

  await pool.query('DELETE FROM public.staff_roles WHERE staff_profile_id=$1', [admin.profile]);
  await pool.query('INSERT INTO public.staff_roles (staff_profile_id,role_id) VALUES ($1,$2)', [cafe.profile, adminRole.id]);
  const beforeFailedRepair = await service.readAssignmentParity();
  await pool.query(`ALTER TABLE public.staff_roles ADD CONSTRAINT fixture_repair_fail
    CHECK (staff_profile_id <> '${admin.profile}'::uuid) NOT VALID`);
  await assert.rejects(reconcileLegacyStaffRoles(pool), { constraint: 'fixture_repair_fail' });
  assert.deepEqual(await service.readAssignmentParity(), beforeFailedRepair);
  await pool.query('ALTER TABLE public.staff_roles DROP CONSTRAINT fixture_repair_fail');
  const repair = await reconcileLegacyStaffRoles(pool);
  assert.equal(Number(repair.before.missing_eligible_admins), 1);
  assert.equal(Number(repair.before.extra_eligible_admins), 1);
  assert.deepEqual([repair.inserted, repair.removed], [1, 1]);
  assertParity(repair.after, 6, 2);
  assert.deepEqual(await repository.listAssignments(addedProfile), assigned);
  const repeat = await reconcileLegacyStaffRoles(pool);
  assert.deepEqual([repeat.inserted, repeat.removed], [0, 0]);

  await pool.query('INSERT INTO public.staff_roles (staff_profile_id,role_id,assigned_by) VALUES ($1,$2,$3)',
    [cafe.profile, adminRole.id, admin.id]);
  await assert.rejects(reconcileLegacyStaffRoles(pool), /attributed conflicts/);
  assert.equal((await repository.listAssignments(cafe.profile)).length, 2);
  await pool.query('DELETE FROM public.staff_roles WHERE staff_profile_id=$1 AND role_id=$2', [cafe.profile, adminRole.id]);
  await pool.query(`INSERT INTO public.permissions (code,display_name,module,description)
    VALUES ('cafe.menu.read','Fixture permission','cafe','Fixture')`);
  await assert.rejects(reconcileLegacyStaffRoles(pool), /requires review/);
  await pool.query("DELETE FROM public.permissions WHERE code='cafe.menu.read'");

  await pool.query("UPDATE public.roles SET is_active=false, deactivated_at=now() WHERE code='CAFE_STAFF'");
  await assert.rejects(provisionStaff(pool, input('inactive'), compatibility), /not available/);
  assert.equal((await repository.listAssignments(cafe.profile))[0].is_active, false);
  assertParity(await service.readAssignmentParity(), 6, 2);
  await pool.query("UPDATE public.roles SET is_active=true, deactivated_at=NULL WHERE code='CAFE_STAFF'");
  await exerciseOperationalResolution(pool, { cafe, admin }, adminRole.id);
  assertParity(await service.readAssignmentParity(), 6, 2);
  assert.equal((await repository.listPermissions()).length, 0);
  t.diagnostic('Parity after expansion: 2 assignments, 1 eligible Admin. Final: 6 assignments, 2 eligible Admins. All differences zero.');
});
