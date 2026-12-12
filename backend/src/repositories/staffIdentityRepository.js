const { isUuid } = require('../services/sessionVerification');

const FIND_ELIGIBLE_STAFF = `
  SELECT u.id, u.user_type, r.name AS role
  FROM public.users AS u
  JOIN public.staff_profiles AS sp ON sp.user_id = u.id
  JOIN public.roles AS r ON r.id = sp.role_id
  WHERE u.id = $1::uuid
    AND u.user_type = 'STAFF'
    AND u.account_status = 'ACTIVE'
    AND u.deleted_at IS NULL`;

const CHECK_REVOCATION = `
  SELECT EXISTS (
    SELECT 1 FROM public.revoked_auth_sessions
    WHERE token_hash = $1 AND expires_at > CURRENT_TIMESTAMP
  ) AS revoked`;

function assertStaffIdentity(identity, userId) {
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)
    || !isUuid(identity.id) || identity.id !== userId || identity.user_type !== 'STAFF'
    || !['ADMIN', 'CAFE_STAFF'].includes(identity.role)) {
    throw new Error('Invalid staff identity result');
  }
}

function resultRows(result) {
  if (!Array.isArray(result?.rows) || result.rowCount !== result.rows.length) {
    throw new Error('Invalid staff query result');
  }
  return result.rows;
}

// query(sql, values) is supplied by the caller and returns a pg-style result.
function createStaffIdentityRepository(query) {
  return {
    async findEligibleStaff(userId) {
      if (!isUuid(userId)) throw new Error('Invalid staff user ID');
      const rows = resultRows(await query(FIND_ELIGIBLE_STAFF, [userId]));
      if (rows.length === 0) return null;
      if (rows.length !== 1) throw new Error('Ambiguous staff identity');
      assertStaffIdentity(rows[0], userId);
      return rows[0];
    },

    async isRevoked(tokenHash) {
      if (typeof tokenHash !== 'string' || tokenHash.length !== 64 || /[^0-9a-f]/.test(tokenHash)) {
        throw new Error('Invalid staff token digest');
      }
      const rows = resultRows(await query(CHECK_REVOCATION, [tokenHash]));
      if (rows.length !== 1 || typeof rows[0]?.revoked !== 'boolean') {
        throw new Error('Invalid staff revocation query result');
      }
      return rows[0].revoked;
    },
  };
}

module.exports = { assertStaffIdentity, createStaffIdentityRepository };
