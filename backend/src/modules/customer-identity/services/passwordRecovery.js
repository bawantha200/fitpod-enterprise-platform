const { createHash, randomBytes } = require('node:crypto');
const { minutes, resetEmail } = require('./resetEmail');
const bcrypt = require('bcryptjs');
const { hasPassword } = require('./authService');

const digest = value => createHash('sha256').update(value).digest('hex');
const binding = user => digest(JSON.stringify([user.id, user.email, user.password_hash]));
const eligible = `u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL
  AND u.password_hash IS NOT NULL AND EXISTS (SELECT 1 FROM public.customer_profiles p WHERE p.user_id=u.id)
  AND (u.customer_password_confirmed OR NOT EXISTS (
    SELECT 1 FROM public.user_auth_providers g WHERE g.user_id=u.id AND g.provider='GOOGLE'))`;

const mailbox = /^[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

function delivery(env) {
  const { FITPOD_RESET_ORIGIN: origin, FITPOD_RESET_FROM: from, BREVO_API_KEY: key,
    FITPOD_RESET_FROM_NAME: name, FITPOD_RESET_TEST_RECIPIENT: recipient } = env;
  if (env.FITPOD_PASSWORD_RECOVERY !== 'true' || env.FITPOD_EMAIL_PROVIDER?.toLowerCase() !== 'brevo' ||
      !key || /\s/.test(key) || !name?.trim() || /[<>\r\n]/.test(name) ||
      !mailbox.test(from) || from.length > 254 || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin)) return null;
  try {
    if (new URL(origin).origin !== origin) return null;
  } catch { return null; }
  if (origin === 'https://localhost:5173' || recipient) {
    if (env.NODE_ENV === 'production' || env.DATABASE_NEON_BRANCH_ID !== 'br-empty-thunder-aomginpm' ||
        origin !== 'https://localhost:5173' || !mailbox.test(recipient)) return null;
  }
  let retryAt = 0;
  return async (email, token) => {
    if (!/^[\w-]{43}$/.test(token) || !mailbox.test(email)) throw new Error('Invalid delivery input');
    if (recipient && recipient.toLowerCase() !== email.toLowerCase()) throw new Error('Recipient not approved');
    if (Date.now() < retryAt) throw new Error('Delivery rate limited');
    const { subject, html, text } = resetEmail(origin, token);
    let response;
    try {
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender: { name, email: from }, to: [{ email }], subject,
          htmlContent: html, textContent: text }),
      });
    } catch {
      throw new Error('Delivery unavailable');
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after')) || 120;
      retryAt = Date.now() + Math.max(1, seconds) * 1000;
      throw new Error('Delivery rate limited');
    }
    if ([401, 403].includes(response.status)) throw new Error('Delivery access denied');
    if ([400, 422].includes(response.status)) throw new Error('Delivery request rejected');
    if (response.status !== 201 || !(await response.json().catch(() => null))?.messageId) {
      throw new Error('Delivery failed');
    }
  };
}

function createRecovery(pool, send, testRecipient) {
  async function request(email, customerId) {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    const { rows } = await pool.query(`SELECT u.id,u.email,u.password_hash FROM public.users u
      WHERE lower(btrim(u.email))=lower($1) AND ${eligible} LIMIT 2`, [email.trim()]);
    if (rows.length !== 1 || !hasPassword(rows[0].password_hash)) return;
    const user = rows[0];
    if (customerId && user.id !== customerId) return;
    if (testRecipient && user.email.trim().toLowerCase() !== testRecipient.toLowerCase()) return;
    const token = randomBytes(32).toString('base64url');
    const hash = digest(token);
    const issued = await pool.query(`INSERT INTO public.customer_password_resets(user_id,token_hash,binding,expires_at)
      VALUES ($1,$2,$3,clock_timestamp()+interval '${minutes} minutes')
      ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,binding=excluded.binding,
        issued_at=excluded.issued_at,expires_at=excluded.expires_at
      WHERE customer_password_resets.issued_at < clock_timestamp()-interval '2 minutes'`,
      [user.id, hash, binding(user)]);
    if (!issued.rowCount) return 'cooldown';
    try { await send(user.email.trim(), token); return 'accepted'; }
    catch {
      await pool.query('DELETE FROM public.customer_password_resets WHERE token_hash=$1', [hash]);
      throw new Error('Reset delivery unavailable');
    }
  }

  async function reset({ token, password, confirmPassword }) {
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token) || typeof password !== 'string' ||
        password !== confirmPassword || password.length < 8 || Buffer.byteLength(password) > 72) return false;
    const hash = digest(token);
    const { rows: [user] } = await pool.query(`SELECT u.id,u.email,u.password_hash,r.binding FROM public.users u
      JOIN public.customer_password_resets r ON r.user_id=u.id
      WHERE r.token_hash=$1 AND r.expires_at>clock_timestamp() AND ${eligible}`, [hash]);
    if (!user || !hasPassword(user.password_hash) || user.binding !== binding(user)) return false;
    const next = await bcrypt.hash(password, 10);
    // One atomic statement. Concurrent attempts must win the same DELETE before updating.
    const result = await pool.query(`WITH consumed AS (
        DELETE FROM public.customer_password_resets WHERE token_hash=$1 AND expires_at>clock_timestamp()
        RETURNING user_id)
      UPDATE public.users u SET password_hash=$2,customer_session_version=gen_random_uuid(),updated_at=now()
      FROM consumed WHERE u.id=consumed.user_id AND u.password_hash=$3 AND u.email=$4 AND ${eligible}`,
      [hash, next, user.password_hash, user.email]);
    return result.rowCount === 1;
  }
  return { request, reset };
}
async function checkRecoverySchema(pool) {
  await pool.query(`SELECT u.customer_session_version, u.customer_password_confirmed,
    r.user_id, r.token_hash, r.binding, r.issued_at, r.expires_at
    FROM public.users u JOIN public.customer_password_resets r ON r.user_id=u.id LIMIT 0`);
}

module.exports = { createRecovery, delivery, checkRecoverySchema, mailbox };
