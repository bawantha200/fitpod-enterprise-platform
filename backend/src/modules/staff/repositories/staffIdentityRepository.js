const { isUuid } = require('../services/sessionVerification');
const { adminRoles } = require('../services/adminPolicy');

// Legacy deployments only have roles.name. Once the new protected roles exist,
// the legacy identity is retired, including for unselected accounts.
const portalRole = `(r.name <> 'ADMIN' OR NOT EXISTS (
  SELECT FROM public.roles WHERE name = 'SUPER_ADMIN'
))`;

const STAFF_JOINS = `
  FROM public.users AS u
  JOIN public.staff_profiles AS sp ON sp.user_id = u.id
  JOIN public.roles AS r ON r.id = sp.role_id`;

const STAFF_ELIGIBILITY = `
    AND u.user_type = 'STAFF'
    AND u.account_status = 'ACTIVE'
    AND u.deleted_at IS NULL AND ${portalRole}`;

const FIND_ELIGIBLE_STAFF = `
  SELECT u.id, u.user_type, r.name AS role,
    CASE WHEN r.name = 'CAFE_STAFF' THEN u.password_hash END AS password_hash${STAFF_JOINS}
  WHERE u.id = $1::uuid${STAFF_ELIGIBILITY}`;

const FIND_STAFF_CREDENTIALS = `
  SELECT u.id, u.password_hash, r.name AS role${STAFF_JOINS}
  WHERE lower(btrim(u.email)) = $1 AND r.name = ANY($2::text[])${STAFF_ELIGIBILITY}
  LIMIT 2`;

const FIND_PORTAL_IDENTITY = `
  SELECT u.id, u.name, u.email, u.user_type, r.name AS role, sp.employee_code${STAFF_JOINS}
  WHERE u.id = $1::uuid AND r.name = $2${STAFF_ELIGIBILITY}`;

const CHECK_REVOCATION = `
  SELECT EXISTS (
    SELECT 1 FROM public.revoked_auth_sessions
    WHERE token_hash = $1 AND expires_at > CURRENT_TIMESTAMP
  ) AS revoked`;

function assertStaffIdentity(identity, userId) {
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)
    || !isUuid(identity.id) || identity.id !== userId || identity.user_type !== 'STAFF'
    || ![...adminRoles, 'CAFE_STAFF'].includes(identity.role)) {
    throw new Error('Invalid staff identity result');
  }
}

function resultRows(result) {
  if (!Array.isArray(result?.rows) || result.rowCount !== result.rows.length) {
    throw new Error('Invalid staff query result');
  }
  return result.rows;
}

function assertTokenHash(tokenHash) {
  if (typeof tokenHash !== 'string' || tokenHash.length !== 64 || /[^a-f0-9]/.test(tokenHash)) {
    throw new Error('Invalid staff token digest');
  }
}

// query(sql, values) is supplied by the caller and returns a pg-style result.
function createStaffIdentityRepository(query) {
  const execute = (text, values, context) => query.supportsAbort && context?.signal
    ? query({ text, values, signal: context.signal })
    : query(text, values);

  return {
    async findStaffCredentials(email, role, context) {
      const rows = resultRows(await execute(FIND_STAFF_CREDENTIALS, [email, Array.isArray(role) ? role : [role]], context));
      if (rows.length > 1) throw new Error('Ambiguous staff credentials');
      return rows[0] ?? null;
    },

    async findEligibleStaff(userId, context) {
      if (!isUuid(userId)) throw new Error('Invalid staff user ID');
      const rows = resultRows(await execute(FIND_ELIGIBLE_STAFF, [userId], context));
      if (rows.length === 0) return null;
      if (rows.length !== 1) throw new Error('Ambiguous staff identity');
      assertStaffIdentity(rows[0], userId);
      return rows[0];
    },

    async findAdminAccess(userId, role, { matchedPasswordHash = null, signal } = {}) {
      if (!isUuid(userId) || !['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(role)) throw new Error('Invalid administrator');
      const verifyPassword = matchedPasswordHash !== null;
      const rows = resultRows(await execute(`
        SELECT sp.admin_auth_version AS "authVersion", array_agg(p.code ORDER BY p.code) AS permissions
        ${STAFF_JOINS}
        JOIN public.staff_roles sr ON sr.staff_profile_id = sp.id AND sr.role_id = r.id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE u.id = $1 AND r.name = $2 AND r.code = $2 AND r.is_active AND r.is_system
          ${verifyPassword ? 'AND u.password_hash = $3' : ''}
          AND p.is_active AND NOT p.is_operationally_assignable AND p.module = 'admin'
          AND p.code LIKE 'admin.%'${STAFF_ELIGIBILITY}
        GROUP BY sp.admin_auth_version`, verifyPassword ? [userId, role, matchedPasswordHash] : [userId, role], { signal }));
      if (!rows.length) return null;
      const [access] = rows;
      if (rows.length !== 1 || !isUuid(access.authVersion) || !Array.isArray(access.permissions)
        || !access.permissions.every(code => typeof code === 'string')) throw new Error('Invalid admin access');
      return access.permissions.includes('admin.portal.access') ? access : null;
    },

    async findPortalIdentity(userId, role, context) {
      if (!isUuid(userId) || ![...adminRoles, 'CAFE_STAFF'].includes(role)) throw new Error('Invalid staff principal');
      const rows = resultRows(await execute(FIND_PORTAL_IDENTITY, [userId, role], context));
      if (rows.length === 0) return null;
      if (rows.length !== 1) throw new Error('Ambiguous staff identity');
      const identity = rows[0];
      assertStaffIdentity(identity, userId);
      if (identity.role !== role) return null;
      if (typeof identity.name !== 'string' || typeof identity.email !== 'string'
        || (identity.employee_code !== null && typeof identity.employee_code !== 'string')) {
        throw new Error('Invalid staff identity fields');
      }
      return { id: identity.id, name: identity.name, email: identity.email, userType: identity.user_type,
        role: identity.role, employeeCode: identity.employee_code };
    },

    async isRevoked(tokenHash, context) {
      assertTokenHash(tokenHash);
      const rows = resultRows(await execute(CHECK_REVOCATION, [tokenHash], context));
      if (rows.length !== 1 || typeof rows[0]?.revoked !== 'boolean') {
        throw new Error('Invalid staff revocation query result');
      }
      return rows[0].revoked;
    },

    async revoke({ tokenHash, expiresAt }) {
      assertTokenHash(tokenHash);
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) throw new Error('Invalid staff token expiry');
      const result = await query(`INSERT INTO public.revoked_auth_sessions (token_hash, expires_at)
        VALUES ($1, to_timestamp($2)) ON CONFLICT (token_hash) DO UPDATE
        SET expires_at = GREATEST(revoked_auth_sessions.expires_at, EXCLUDED.expires_at)`, [tokenHash, expiresAt]);
      if (result?.rowCount !== 1) throw new Error('Staff revocation was not recorded');
    },
  };
}

module.exports = { assertStaffIdentity, createStaffIdentityRepository };
