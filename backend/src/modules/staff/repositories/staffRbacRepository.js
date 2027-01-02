const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const paritySql = readFileSync(join(__dirname, '../../../../database/checks/staff_rbac_legacy_parity.sql'), 'utf8');

function createStaffRbacRepository(executor) {
  return {
    async recordProvisionedAssignment(staffProfileId, roleId, assignedBy) {
      const result = await executor.query(`INSERT INTO public.staff_roles (staff_profile_id, role_id, assigned_by)
        SELECT id, role_id, $3 FROM public.staff_profiles WHERE id = $1 AND role_id = $2`,
      [staffProfileId, roleId, assignedBy]);
      if (result.rowCount !== 1) throw new Error('Staff role assignment was not recorded.');
    },

    async listAssignments(staffProfileId) {
      const { rows } = await executor.query(`SELECT sr.role_id, r.code, r.is_active, sr.assigned_by, sr.assigned_at
        FROM public.staff_roles sr JOIN public.roles r ON r.id = sr.role_id
        WHERE sr.staff_profile_id = $1 ORDER BY r.code`, [staffProfileId]);
      return rows;
    },

    async findActiveRole(code) {
      const { rows } = await executor.query(`SELECT id, name, code, is_system FROM public.roles
        WHERE code = $1 AND is_active`, [code]);
      return rows[0] ?? null;
    },

    async listPermissions() {
      const { rows } = await executor.query(`SELECT id, code, display_name, module, description,
        is_operationally_assignable, is_active FROM public.permissions ORDER BY code`);
      return rows;
    },

    async listRolePermissions(roleId) {
      const { rows } = await executor.query(`SELECT p.id, p.code, p.is_active, p.is_operationally_assignable
        FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
        WHERE rp.role_id = $1 ORDER BY p.code`, [roleId]);
      return rows;
    },

    // One statement keeps account eligibility and the grant snapshot consistent.
    async findOperationalAccess(userId) {
      const { rows } = await executor.query(`SELECT sp.id AS staff_profile_id, ARRAY(
          SELECT DISTINCT p.code
          FROM public.staff_roles sr
          JOIN public.roles r ON r.id = sr.role_id
          JOIN public.role_permissions rp ON rp.role_id = r.id
          JOIN public.permissions p ON p.id = rp.permission_id
          WHERE sr.staff_profile_id = sp.id AND r.is_active AND NOT r.is_system AND r.code NOT IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN')
            AND p.is_active AND p.is_operationally_assignable AND p.code NOT LIKE 'admin.%'
          ORDER BY p.code
        ) AS permissions, ARRAY(
          SELECT jsonb_build_object('code',r.code,'name',coalesce(to_jsonb(r)->>'display_name',r.name),'active',r.is_active)
          FROM public.staff_roles sr JOIN public.roles r ON r.id = sr.role_id
          WHERE sr.staff_profile_id = sp.id
          ORDER BY r.is_active DESC, r.code
        ) AS roles
        FROM public.users u JOIN public.staff_profiles sp ON sp.user_id = u.id
        WHERE u.id = $1 AND u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL`, [userId]);
      return rows[0] ?? null;
    },

    async readParity() {
      const { rows: [parity] } = await executor.query(paritySql);
      return parity;
    },

    async lockForReconciliation() {
      await executor.query('LOCK TABLE public.roles IN SHARE MODE');
      await executor.query('LOCK TABLE public.staff_profiles, public.staff_roles IN SHARE ROW EXCLUSIVE MODE');
      await executor.query('LOCK TABLE public.permissions, public.role_permissions IN SHARE MODE');
    },

    async checkReconciliationBoundary() {
      const { rows: [state] } = await executor.query(`SELECT
        EXISTS (SELECT FROM public.permissions) OR EXISTS (SELECT FROM public.role_permissions)
          OR EXISTS (SELECT FROM public.roles WHERE code NOT IN ('ADMIN', 'CAFE_STAFF')) AS beyond_compatibility,
        EXISTS (SELECT FROM public.staff_roles sr JOIN public.staff_profiles sp ON sp.id = sr.staff_profile_id
          WHERE sr.role_id <> sp.role_id AND sr.assigned_by IS NOT NULL) AS attributed_conflict`);
      return state;
    },

    async reconcileAssignments() {
      const removed = await executor.query(`DELETE FROM public.staff_roles sr USING public.staff_profiles sp
        WHERE sp.id = sr.staff_profile_id AND sr.role_id <> sp.role_id`);
      const inserted = await executor.query(`INSERT INTO public.staff_roles (staff_profile_id, role_id)
        SELECT sp.id, sp.role_id FROM public.staff_profiles sp
        WHERE NOT EXISTS (SELECT FROM public.staff_roles sr WHERE sr.staff_profile_id = sp.id AND sr.role_id = sp.role_id)`);
      return { removed: removed.rowCount, inserted: inserted.rowCount };
    },
  };
}

module.exports = { createStaffRbacRepository };
