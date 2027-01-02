const { randomBytes, randomUUID, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { createStaffRbacRepository } = require('../repositories/staffRbacRepository');
const { unprivilegedStaff } = require('../repositories/staffPortalRepository');
const { catalogue, isOperational, isSessionPermission, reject } = require('./staffManagementPolicy');
const { isCompromised, compromisedMessage } = require('./operationalStaffPassword');

const pendingPassword = '!staff-setup-pending';
const digest = code => createHash('sha256').update(code, 'ascii').digest();
const protectedRole = "(r.is_system OR r.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN','CAFE_STAFF'))";
// The managed union can be assigned once its controlled grant is installed.
const assignableRole = `(r.is_active AND NOT r.is_system AND (
  r.code NOT IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN','CAFE_STAFF')
  OR (r.code='CAFE_STAFF' AND EXISTS (
    SELECT FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id
    WHERE rp.role_id=r.id AND p.code='inventory.stock.adjust' AND p.is_active AND p.is_operationally_assignable
  ))
))`;
const staffColumns = 'u.id,u.name,u.email,u.account_status AS status,p.id AS "profileId",p.employee_code AS "employeeCode",p.phone,p.joined_date::text AS "joinedDate",u.updated_at::text AS version';
const staffJoin = 'FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id LEFT JOIN public.roles legacy ON legacy.id=p.role_id';
const eligibleAdmin = "u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL AND legacy.name=legacy.code AND (legacy.code='SUPER_ADMIN' OR (legacy.code='ADMIN' AND NOT EXISTS (SELECT FROM public.roles WHERE code='SUPER_ADMIN'))) AND legacy.is_active AND legacy.is_system";

async function transaction(pool, work) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query("BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='6s'");
    await db.query('SELECT pg_advisory_xact_lock(46190,1)');
    const value = await work(db);
    await db.query('COMMIT');
    return value;
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    db.release(discard);
  }
}

async function readStaffDetail(db, id, shared) {
  const setupPending = shared ? 'public.fitpod_staff_credential_matches(u.id,$2)' : 'u.password_hash=$2';
  const { rows: [staff] } = await db.query(
    'SELECT ' + staffColumns + ',coalesce(legacy.is_system,false) OR coalesce(legacy.code IN (\'ADMIN\',\'SUPER_ADMIN\',\'SYSTEM_ADMIN\'),false) AS protected,'
      + ' ' + setupPending + ' AS "setupPending" ' + staffJoin + " WHERE u.id=$1 AND u.user_type='STAFF' AND u.deleted_at IS NULL",
    [id, pendingPassword]);
  if (!staff) reject(404, 'Staff account unavailable.');
  const { rows: roles } = await db.query('SELECT r.id,r.code,coalesce(r.display_name,r.name) AS name,r.is_active AS active,'
    + protectedRole + ' AS protected FROM public.staff_roles sr JOIN public.roles r ON r.id=sr.role_id WHERE sr.staff_profile_id=$1 ORDER BY r.code', [staff.profileId]);
  const access = staff.protected ? null : await createStaffRbacRepository(db).findOperationalAccess(id);
  return { ...staff, roles, permissions: access?.permissions.filter(isSessionPermission) ?? [] };
}

async function roleDetail(db, id) {
  const { rows: [role] } = await db.query('SELECT r.id,r.code,coalesce(r.display_name,r.name) AS name,r.description,'
    + 'r.is_active AS active,r.updated_at::text AS version,' + protectedRole + ' AS protected FROM public.roles r WHERE r.id=$1', [id]);
  if (!role) reject(404, 'Role unavailable.');
  const grants = await createStaffRbacRepository(db).listRolePermissions(id);
  const { rows: members } = await db.query(
    "SELECT u.id,u.name,u.account_status AS status FROM public.staff_roles sr JOIN public.staff_profiles p ON p.id=sr.staff_profile_id"
      + " JOIN public.users u ON u.id=p.user_id WHERE sr.role_id=$1 AND u.user_type='STAFF' AND u.deleted_at IS NULL ORDER BY lower(u.name),u.id", [id]);
  // Migration grants may change independently of roles.updated_at.
  const permissions = grants.map(grant => grant.code);
  const version = digest(JSON.stringify([role.version, permissions])).toString('base64url');
  return { ...role, version, permissions, members };
}

function editable(record, version) {
  if (record.protected) reject(403, 'This account or role is protected.');
  if (record.version !== version) reject(409, 'The record changed. Reload it before saving.');
}

async function storeAudit(db, actor, target, action, before, after) {
  await db.query('INSERT INTO public.staff_management_audit (actor_id,target_id,action,before_values,after_values,correlation_id) VALUES ($1,$2,$3,$4,$5,$6)',
    [actor,target,action,before,after,randomUUID()]);
}

async function replaceAssignments(db, profile, roles, actor) {
  const { rowCount } = await db.query('SELECT r.id FROM public.roles r WHERE r.id=ANY($1::uuid[]) AND ' + assignableRole, [roles]);
  if (rowCount !== roles.length) reject(400, 'Select active operational roles.');
  await db.query('DELETE FROM public.staff_roles sr USING public.roles r WHERE sr.staff_profile_id=$1'
    + " AND sr.role_id=r.id AND NOT r.is_system AND r.code NOT IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')"
    + ' AND (r.code<>\'CAFE_STAFF\' OR ' + assignableRole + ') AND NOT (r.id=ANY($2::uuid[]))', [profile, roles]);
  await db.query('INSERT INTO public.staff_roles (staff_profile_id,role_id,assigned_by) SELECT $1,id,$3'
    + ' FROM unnest($2::uuid[]) AS chosen(id) ON CONFLICT DO NOTHING', [profile,roles,actor]);
}

async function writeGrants(db, id, codes, previous = []) {
  const adjustment = 'inventory.stock.adjust';
  if (previous.some(code => code !== adjustment && !isOperational(code))) reject(409, 'The role contains unmanaged permissions.');
  if (!codes.every(isOperational)) reject(400, 'Only approved operational permissions may be selected.');
  if (previous.includes(adjustment)) {
    if (!['inventory.stock.read', 'inventory.movements.read'].every(code => codes.includes(code))) {
      reject(409, 'Keep stock and movement read permissions while stock adjustment is enabled.');
    }
    codes = [...codes, adjustment];
  }
  const checked = [...new Set([...previous, ...codes])];
  const { rowCount } = await db.query(
    'SELECT id FROM public.permissions WHERE code=ANY($1::text[]) AND is_active AND is_operationally_assignable', [checked]);
  if (rowCount !== checked.length) reject(409, 'A selected permission is currently unavailable.');
  await db.query('DELETE FROM public.role_permissions WHERE role_id=$1 AND permission_id NOT IN (SELECT id FROM public.permissions WHERE code=ANY($2::text[]))', [id,codes]);
  await db.query('INSERT INTO public.role_permissions (role_id,permission_id) SELECT $1,id FROM public.permissions WHERE code=ANY($2::text[]) ON CONFLICT DO NOTHING', [id,codes]);
}

async function issueSetup(db, id) {
  const code = randomBytes(32).toString('base64url');
  const { rows: [{ expiresAt }] } = await db.query(
    "INSERT INTO public.staff_initial_credentials (user_id,token_digest,expires_at) VALUES ($1,$2,clock_timestamp()+interval '15 minutes')"
      + ' ON CONFLICT (user_id) DO UPDATE SET token_digest=excluded.token_digest,expires_at=excluded.expires_at RETURNING expires_at AS "expiresAt"', [id,digest(code)]);
  return { code, expiresAt };
}

async function requireExpandedWriters(db) {
  const { rows: [gate] } = await db.query('SELECT expanded_writers AND expanded_authorization AS allowed FROM public.fitpod_staff_activation WHERE singleton');
  if (!gate?.allowed) reject(503, 'Expanded Staff writes are disabled.');
}

function createStaffManagementService(pool, { shared = false, checkCompromised = isCompromised } = {}) {
  const staffDetail = (db, id) => readStaffDetail(db, id, shared);
  async function write(actor, work) {
    return transaction(pool, async db => {
      // Use the same lock order as the Staff menu write, then recheck the verified Admin inside the transaction.
      if (shared) await requireExpandedWriters(db);
      else await db.query('LOCK TABLE public.roles,public.staff_roles,public.permissions,public.role_permissions IN SHARE ROW EXCLUSIVE MODE');
      const { rowCount } = await db.query('SELECT u.id ' + staffJoin + ' WHERE u.id=$1 AND ' + eligibleAdmin + ' FOR SHARE OF u,p', [actor]);
      if (!rowCount) reject(403, 'An eligible administrator is required.');
      const result = await work(db);
      const { rows: [{ allowed }] } = await db.query('SELECT public.staff_management_eligible_admin() AS allowed');
      if (!allowed) reject(409, 'At least one eligible Admin is required.');
      return result;
    });
  }

  let setupInProgress = 0;
  return {
    async accounts({ search, status, role, page }) {
      const { rows } = await pool.query('SELECT ' + staffColumns + ',coalesce(legacy.is_system,false) AS protected,'
        + ' count(*) OVER()::int AS total_count ' + staffJoin
        + " WHERE u.user_type='STAFF' AND u.deleted_at IS NULL AND ($1='' OR strpos(lower(u.name),$1)>0 OR strpos(lower(u.email),$1)>0 OR strpos(lower(p.employee_code),$1)>0)"
        + " AND ($2='' OR u.account_status=$2) AND ($3::uuid IS NULL OR EXISTS (SELECT FROM public.staff_roles sr WHERE sr.staff_profile_id=p.id AND sr.role_id=$3))"
        + ' ORDER BY lower(u.name),u.id LIMIT 20 OFFSET $4', [search,status,role,(page-1)*20]);
      return { accounts: rows.map(({ total_count, ...row }) => row), total: rows[0]?.total_count ?? 0, page };
    },
    account: id => staffDetail(pool, id),
    async roles() {
      const { rows } = await pool.query('SELECT r.id,r.code,coalesce(r.display_name,r.name) AS name,r.is_active AS active,'
        + protectedRole + ' AS protected,' + assignableRole + ' AS assignable FROM public.roles r ORDER BY r.code');
      return rows;
    },
    role: id => roleDetail(pool,id),
    async permissions() {
      const { rows } = await pool.query('SELECT code FROM public.permissions WHERE is_active AND is_operationally_assignable');
      const active = new Set(rows.map(row => row.code));
      return catalogue.map(item => ({ ...item, assignable: item.assignable && active.has(item.code) }));
    },
    createAccount: (actor, input) => write(actor, async db => {
      const { rows: [user] } = await db.query(
        "INSERT INTO public.users(name,email,password_hash,user_type,account_status) VALUES ($1,$2,$3,'STAFF','ACTIVE') RETURNING id",
        [input.name,input.email,pendingPassword]);
      const { rows: [profile] } = await db.query(
        'INSERT INTO public.staff_profiles(user_id,role_id,employee_code,phone,joined_date) VALUES ($1,NULL,$2,$3,$4) RETURNING id',
        [user.id,input.employeeCode,input.phone,input.joinedDate]);
      await replaceAssignments(db,profile.id,input.roleIds,actor);
      const setup = await issueSetup(db,user.id);
      const account = await staffDetail(db,user.id);
      await storeAudit(db,actor,user.id,'staff.created',null,account);
      return { account, setup };
    }),
    editAccount: (actor, id, input) => write(actor, async db => {
      const before = await staffDetail(db,id);
      editable(before,input.version);
      if (before.status === 'DEACTIVATED') reject(409, 'Deactivated accounts are read-only.');
      await db.query('UPDATE public.users SET name=$2,updated_at=clock_timestamp() WHERE id=$1', [id,input.name]);
      await db.query('UPDATE public.staff_profiles SET phone=$2,joined_date=$3 WHERE user_id=$1', [id,input.phone,input.joinedDate]);
      const after = await staffDetail(db,id);
      await storeAudit(db,actor,id,'staff.updated',before,after);
      return after;
    }),
    assign: (actor, id, input) => write(actor, async db => {
      const before = await staffDetail(db,id);
      editable(before,input.version);
      if (before.status === 'DEACTIVATED') reject(409, 'Deactivated accounts are read-only.');
      await replaceAssignments(db,before.profileId,input.roleIds,actor);
      await db.query('UPDATE public.users SET updated_at=clock_timestamp() WHERE id=$1',[id]);
      const after = await staffDetail(db,id);
      await storeAudit(db,actor,id,'staff.roles_changed',{ roles: before.roles },{ roles: after.roles });
      return after;
    }),
    status: (actor, id, input) => write(actor, async db => {
      const before = await staffDetail(db,id);
      editable(before,input.version);
      if (before.status === 'DEACTIVATED' || before.status === input.status) reject(409, 'This status transition is unavailable.');
      await db.query('UPDATE public.users SET account_status=$2,updated_at=clock_timestamp() WHERE id=$1',[id,input.status]);
      if (input.status !== 'ACTIVE') await db.query('DELETE FROM public.staff_initial_credentials WHERE user_id=$1',[id]);
      const after = await staffDetail(db,id);
      await storeAudit(db,actor,id,'staff.status_changed',{ status: before.status },{ status: after.status, reason: input.reason });
      return after;
    }),
    reissue: (actor,id) => write(actor, async db => {
      const account = await staffDetail(db,id);
      if (account.protected || !account.setupPending || account.status !== 'ACTIVE') reject(409, 'Initial setup is unavailable for this account.');
      const setup = await issueSetup(db,id);
      await storeAudit(db,actor,id,'staff.setup_reissued',null,{ expiresAt: setup.expiresAt });
      return setup;
    }),
    resetPassword: (actor,id,input) => {
      if (actor.role !== 'SUPER_ADMIN') reject(403, 'Super Admin access required.');
      return write(actor.id, async db => {
        // Legacy ADMIN fallback is deliberately not valid for credential resets.
        const admin = await db.query('SELECT u.id ' + staffJoin
          + " WHERE u.id=$1 AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL"
          + " AND legacy.code='SUPER_ADMIN' AND legacy.name=legacy.code AND legacy.is_system AND legacy.is_active"
          + " AND EXISTS (SELECT FROM public.staff_roles sr WHERE sr.staff_profile_id=p.id AND sr.role_id=legacy.id)"
          + " AND NOT EXISTS (SELECT FROM (VALUES ('admin.security.manage'), ('admin.staff_accounts.manage')) required(code)"
          + " WHERE NOT EXISTS (SELECT FROM public.role_permissions rp JOIN public.permissions perm ON perm.id=rp.permission_id"
          + " WHERE rp.role_id=legacy.id AND perm.code=required.code AND perm.is_active AND NOT perm.is_operationally_assignable))"
          + ' FOR SHARE OF u,p', [actor.id]);
        if (!admin.rowCount || id === actor.id) reject(403, 'Protected credential reset denied.');
        const before = await staffDetail(db,id);
        editable(before,input.version);
        if (before.status !== 'ACTIVE' || before.setupPending) reject(409, 'Reset requires an active Staff account with an existing password.');
        // Use the existing pending-credential sentinel and revocation trigger.
        // Also exclude protected roles via either role assignment model.
        const changed = await db.query(`UPDATE public.users u
          SET password_hash=$2,updated_at=clock_timestamp()
          FROM public.staff_profiles p WHERE u.id=$1 AND p.user_id=u.id
            AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
            AND u.updated_at::text=$3 AND ${unprivilegedStaff}`,
          [id,pendingPassword,input.version]);
        if (changed.rowCount !== 1) reject(409, 'Staff account changed or is protected.');
        const setup = await issueSetup(db,id);
        await storeAudit(db,actor.id,id,'staff.password_reset_issued',null,
          { reason: input.reason, expiresAt: setup.expiresAt });
        return setup;
      });
    },
    async activate({ code,password }) {
      if (setupInProgress >= 4) reject(429, 'Too many setup requests.');
      setupInProgress++;
      try {
        const candidate = digest(code);
        const { rowCount } = await pool.query(`SELECT c.user_id FROM public.staff_initial_credentials c
          JOIN public.staff_profiles p ON p.user_id=c.user_id
          WHERE c.token_digest=$1 AND c.expires_at>clock_timestamp() AND ${unprivilegedStaff}`, [candidate]);
        if (!rowCount) reject(400, 'Invalid or expired setup code.');
        if (await checkCompromised(password)) reject(400, compromisedMessage);
        const hash = await bcrypt.hash(password, 10);
        await transaction(pool, async db => {
          if (shared) await requireExpandedWriters(db);
          else await db.query('LOCK TABLE public.roles, public.staff_roles IN SHARE MODE');
          const { rows: [setup] } = await db.query(
            'DELETE FROM public.staff_initial_credentials WHERE token_digest=$1 AND expires_at>clock_timestamp() RETURNING user_id',[candidate]);
          if (!setup) reject(400, 'Invalid or expired setup code.');
          const match = shared ? 'public.fitpod_staff_credential_matches(u.id,$3)' : 'u.password_hash=$3';
          const result = await db.query(`UPDATE public.users u SET password_hash=$2,updated_at=clock_timestamp()
            FROM public.staff_profiles p WHERE u.id=$1 AND p.user_id=u.id AND ${match} AND ${unprivilegedStaff}
            AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL`,
            [setup.user_id,hash,pendingPassword]);
          if (!result.rowCount) reject(400, 'Invalid or expired setup code.');
        });
      } finally { setupInProgress--; }
    },
    createRole: (actor,input) => write(actor, async db => {
      const { rows: [role] } = await db.query('INSERT INTO public.roles (code,name,display_name,description) VALUES ($1,$1,$2,$3) RETURNING id',
        [input.code,input.name,input.description]);
      await writeGrants(db,role.id,input.permissions);
      const after = await roleDetail(db,role.id);
      await storeAudit(db,actor,role.id,'role.created',null,after);
      return after;
    }),
    editRole: (actor,id,input) => write(actor, async db => {
      const before = await roleDetail(db,id);
      editable(before,input.version);
      if (!before.active) reject(409,'Inactive roles are read-only.');
      await db.query('UPDATE public.roles SET display_name=$2,description=$3,updated_at=clock_timestamp() WHERE id=$1',[id,input.name,input.description]);
      if (input.permissions !== undefined) await writeGrants(db,id,input.permissions,before.permissions);
      const after = await roleDetail(db,id);
      await storeAudit(db,actor,id,'role.updated',before,after);
      return after;
    }),
    deactivateRole: (actor,id,input) => write(actor, async db => {
      const before = await roleDetail(db,id);
      editable(before,input.version);
      if (!before.active) reject(409,'Role is already inactive.');
      await db.query('UPDATE public.roles SET is_active=false,deactivated_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1',[id]);
      const after = await roleDetail(db,id);
      await storeAudit(db,actor,id,'role.deactivated',{ active: true },{ active: false, reason: input.reason });
      return after;
    }),
  };
}

module.exports = { createStaffManagementService };
