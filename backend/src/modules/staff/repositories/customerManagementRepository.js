const { randomUUID } = require('node:crypto');
const { reject } = require('../services/staffManagementPolicy');

// A deactivation is terminal but remains visible. Exclude independently deleted records.
const scope = "u.user_type='CUSTOMER' AND u.deleted_at IS NULL";
const columns = `u.id,u.name,u.email,u.user_type AS type,u.account_status AS status,
  u.created_at AS registered,u.email_verification_status AS verification,
  CASE WHEN g.google AND c.password AND u.customer_password_confirmed THEN 'both'
       WHEN g.google THEN 'google' WHEN c.password THEN 'password' ELSE 'unknown' END AS method`;
const source = `FROM public.users u
 CROSS JOIN LATERAL (SELECT EXISTS(SELECT FROM public.user_auth_providers a
   WHERE a.user_id=u.id AND a.provider='GOOGLE') AS google) g
 CROSS JOIN LATERAL (SELECT u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$' AS password) c`;
const sortColumns = { registered: 'registered', name: 'name', email: 'email', status: 'status' };
async function stats(pool) {
  return (
    await pool.query(`SELECT count(*)::int total,
 count(*) FILTER (WHERE account_status='ACTIVE')::int active,
 count(*) FILTER (WHERE account_status='SUSPENDED')::int suspended,
 count(*) FILTER (WHERE account_status='DEACTIVATED')::int deactivated
 FROM public.users u WHERE ${scope}`)
  ).rows[0];
}
async function list(pool, { search, status, method, sort, direction, page, limit }) {
  const order = sortColumns[sort] + ' ' + direction + ', id';
  const result = await pool.query(
    `WITH matches AS (
 SELECT * FROM (SELECT ${columns} ${source} WHERE ${scope}
 AND ($1='' OR strpos(lower(u.name),lower($1))>0 OR strpos(lower(u.email),lower($1))>0
 OR strpos(u.id::text,lower($1))>0)
 AND ($2='' OR u.account_status::text=$2)) accounts WHERE ($3='' OR method=$3))
 SELECT (SELECT count(*)::int FROM matches) total,
 COALESCE((SELECT json_agg(items ORDER BY ${order}) FROM
 (SELECT * FROM matches ORDER BY ${order} LIMIT $4 OFFSET $5) items),'[]') items`,
    [search, status, method, limit, (page - 1) * limit],
  );
  return result.rows[0];
}
async function detail(pool, id) {
  const { rows } = await pool.query(
    `SELECT ${columns},u.updated_at AS updated,u.updated_at::text AS version,
 p.phone,to_char(p.date_of_birth,'YYYY-MM-DD') AS birthday,
 extract(year from age((now() AT TIME ZONE 'Asia/Colombo')::date,p.date_of_birth))::int age
 ${source} LEFT JOIN public.customer_profiles p ON p.user_id=u.id WHERE ${scope} AND u.id=$1`,
    [id],
  );
  if (!rows.length) reject(404, 'Customer unavailable.');
  return rows[0];
}
async function history(pool, id) {
  const { rows } = await pool.query(
    `SELECT a.actor_id,a.target_id,a.action,a.before_values->>'status' AS previous,
 a.after_values->>'status' AS status,a.after_values->>'reason' AS reason,a.occurred_at,a.correlation_id
 FROM public.staff_management_audit a JOIN public.users u ON u.id=a.target_id
 WHERE ${scope} AND u.id=$1 AND a.action='customer.status_changed'
 ORDER BY a.occurred_at DESC,a.id DESC LIMIT 50`,
    [id],
  );
  return rows;
}
async function change(pool, actor, id, input, validate) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='5s'");
    const admin = await db.query(
      `SELECT u.id FROM public.users u JOIN public.staff_profiles p ON p.user_id=u.id
 JOIN public.roles r ON r.id=p.role_id WHERE u.id=$1 AND u.account_status='ACTIVE'
 AND u.deleted_at IS NULL AND u.user_type='STAFF' AND r.name='ADMIN' AND r.code='ADMIN'
 AND r.is_active AND r.is_system FOR SHARE OF u,p,r`,
      [actor],
    );
    if (!admin.rowCount) reject(403, 'Admin access required.');
    const {
      rows: [current],
    } = await db.query(
      `SELECT u.account_status AS status,u.updated_at::text AS version FROM public.users u
 WHERE ${scope} AND u.id=$1 FOR UPDATE`,
      [id],
    );
    if (!current) reject(404, 'Customer unavailable.');
    validate(current, input);
    const result = await db.query(
      `UPDATE public.users u SET account_status=$2,updated_at=clock_timestamp(),
 customer_session_version=gen_random_uuid() WHERE ${scope} AND u.id=$1 RETURNING account_status AS status`,
      [id, input.status],
    );
    if (result.rows[0]?.status !== input.status) throw new Error('Status update failed');
    // An outstanding recovery link must not regain access after reactivation.
    await db.query('DELETE FROM public.customer_password_resets WHERE user_id=$1', [id]);
    const audit = await db.query(
      `INSERT INTO public.staff_management_audit
 (actor_id,target_id,action,before_values,after_values,correlation_id)
 VALUES ($1,$2,'customer.status_changed',$3,$4,$5)`,
      [actor, id, { status: current.status }, { status: input.status, reason: input.reason }, randomUUID()],
    );
    if (audit.rowCount !== 1) throw new Error('Audit failed');
    await db.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    try {
      await db.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    db.release(discard);
  }
}
module.exports = { stats, list, detail, history, change, sortColumns };
