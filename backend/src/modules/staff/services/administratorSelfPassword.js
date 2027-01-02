const { createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { administratorPasswordChangeFields } = require('./administratorPasswordPolicy');
const { reject } = require('./staffManagementPolicy');
const { isUuid } = require('./sessionVerification');

const routine = 'public.fitpod_admin_change_own_password(uuid,uuid,uuid,text)';

function createAdministratorSelfPassword({ pool, readPool, limitPasswordWork, localPasswordOnly = false }) {
  const changeRoutine = localPasswordOnly ? 'public.fitpod_admin_local_password_change(uuid,uuid,uuid,text)' : routine;
  async function available() {
    const { rows: [state] } = await pool.query('SELECT to_regprocedure($1) IS NOT NULL AS enabled', [changeRoutine]);
    return state?.enabled === true;
  }

  async function change(actor, sid, body) {
    if (!isUuid(actor) || !isUuid(sid)) reject(403, 'A verified persistent Admin session is required.');
    const { currentPassword, newPassword } = administratorPasswordChangeFields(body);
    if (!await available()) reject(503, 'Administrator password changes are unavailable.');
    return limitPasswordWork(async () => {
      // Read only through the separate, existing authentication pool.
      const { rows: [identity] } = await readPool.query(`SELECT u.password_hash AS verifier
        FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
        JOIN public.roles r ON r.id=sp.role_id JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
        WHERE u.id=$1 AND u.user_type='STAFF' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL
          AND r.code='SUPER_ADMIN' AND r.name=r.code AND r.is_system AND r.is_active`, [actor]);
      if (!identity || !await bcrypt.compare(currentPassword, identity.verifier)) {
        reject(400, 'Current password verification failed.');
      }
      if (await bcrypt.compare(newPassword, identity.verifier)) reject(400, 'Choose a different password.');
      const verifier = await bcrypt.hash(newPassword, 10);
      // The proof is tied to this particular replacement, actor, session and
      // credential version. Plaintext passwords never enter SQL or audit data.
      const intent = { operation: 'change-own-password',
        verifierDigest: createHash('sha256').update(verifier, 'utf8').digest('hex') };
      const { rows: [authorization] } = await pool.query(localPasswordOnly
        ? 'SELECT public.fitpod_admin_local_password_authorize($1,$2,$3,$4) AS proof'
        : 'SELECT public.fitpod_admin_setup_authorize($1,$2,$3,$4) AS proof',
        [actor, sid, identity.verifier, localPasswordOnly ? intent.verifierDigest : intent]);
      if (!authorization?.proof) reject(409, 'Your account or session changed. Sign in again before retrying.');
      const { rows: [result] } = await pool.query(localPasswordOnly
        ? 'SELECT public.fitpod_admin_local_password_change($1,$2,$3,$4) AS changed'
        : 'SELECT public.fitpod_admin_change_own_password($1,$2,$3,$4) AS changed',
        [actor, sid, authorization.proof, verifier]);
      if (result?.changed !== true) reject(409, 'Your account or session changed. Sign in again before retrying.');
    });
  }
  return { available, change };
}

module.exports = { createAdministratorSelfPassword, routine };
