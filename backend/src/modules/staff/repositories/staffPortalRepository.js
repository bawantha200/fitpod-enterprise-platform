const eligible = `u.user_type = 'STAFF' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
  AND NOT EXISTS (SELECT FROM public.roles legacy WHERE legacy.id = p.role_id AND legacy.code IN ('ADMIN','SUPER_ADMIN','SYSTEM_ADMIN'))`;
const deadline = "least(s.last_activity_at + interval '30 minutes', s.created_at + interval '12 hours')";
const active = `s.revoked_at IS NULL AND ${deadline} > clock_timestamp()`;

function createStaffPortalRepository(db, { shared = false } = {}) {
  return {
    async credentials(email) {
      const sql = shared ? 'SELECT * FROM public.fitpod_staff_login_credential($1)'
        : `SELECT u.id, u.password_hash FROM public.users u
          JOIN public.staff_profiles p ON p.user_id = u.id WHERE lower(btrim(u.email)) = $1 AND ${eligible} LIMIT 2`;
      const { rows } = await db.query(sql, [email]);
      return rows.length === 1 ? rows[0] : null;
    },
    async establish(user, digest, previous) {
      const match = shared ? 'public.fitpod_staff_credential_matches(id,$2)'
        : 'password_hash = $2';
      const { rows } = await db.query(`WITH locked_user AS MATERIALIZED (
          SELECT u.id${shared ? '' : ',u.password_hash'} FROM public.users u JOIN public.staff_profiles p ON p.user_id = u.id
          WHERE u.id = $1 AND ${eligible} FOR UPDATE OF u,p
        ), eligible_user AS MATERIALIZED (
          SELECT id FROM locked_user WHERE ${match}
        ), previous AS (
          UPDATE public.staff_portal_sessions SET revoked_at = clock_timestamp()
          WHERE token_digest = $4 AND revoked_at IS NULL AND EXISTS (SELECT FROM eligible_user)
        ), stamp AS (SELECT clock_timestamp() AS at)
        INSERT INTO public.staff_portal_sessions (token_digest, user_id, created_at, last_activity_at)
        SELECT $3, id, at, at FROM eligible_user CROSS JOIN stamp RETURNING user_id`,
      [user.id, user.password_hash, digest, previous]);
      return rows.length === 1;
    },
    async current(digest, lock = false) {
      const { rows } = await db.query(`SELECT u.id, u.name, p.employee_code AS "employeeCode",
          ${deadline} AS "expiresAt", s.created_at + interval '12 hours' AS "absoluteExpiresAt",
          clock_timestamp() AS "serverNow"
        FROM public.staff_portal_sessions s JOIN public.users u ON u.id = s.user_id
        JOIN public.staff_profiles p ON p.user_id = u.id
        WHERE s.token_digest = $1 AND ${active} AND ${eligible}
        ${lock ? 'FOR UPDATE OF u,p,s' : ''}`, [digest]);
      return rows[0] ?? null;
    },
    async extend(digest) {
      const { rowCount } = await db.query(`WITH stamp AS MATERIALIZED (SELECT clock_timestamp() AS at)
        UPDATE public.staff_portal_sessions s SET last_activity_at = greatest(s.last_activity_at, stamp.at)
        FROM stamp WHERE s.token_digest = $1 AND s.revoked_at IS NULL AND ${deadline} > stamp.at`, [digest]);
      return rowCount === 1;
    },
    async revoke(digest) {
      await db.query(`UPDATE public.staff_portal_sessions SET revoked_at = clock_timestamp()
        WHERE token_digest = $1 AND revoked_at IS NULL`, [digest]);
    },
  };
}

module.exports = { createStaffPortalRepository };
