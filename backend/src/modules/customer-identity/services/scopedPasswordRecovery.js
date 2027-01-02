const { createHash, randomBytes } = require('node:crypto');
const hashPassword = password => require('bcryptjs').hash(password, 10);

const digest = value => createHash('sha256').update(value).digest('hex');
const emailAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const signatures = [
  'public.fitpod_customer_recovery_issue(text,uuid,uuid,text,text,text)',
  'public.fitpod_customer_recovery_valid(text)',
  'public.fitpod_customer_recovery_discard(text)',
  'public.fitpod_customer_recovery_complete(text,text)',
];

function createScopedRecovery(pool, send, testRecipient, { hashCredential = hashPassword } = {}) {
  async function available() {
    if (typeof send !== 'function') return false;
    try {
      const { rows: [row] } = await pool.query(`SELECT bool_and(coalesce(
        has_function_privilege(current_user,to_regprocedure(signature),'EXECUTE'),false)) AS available
        FROM unnest($1::text[]) AS f(signature)`, [signatures]);
      return row?.available === true;
    } catch { return false; }
  }

  async function issue(email, target, actor, version, reason) {
    if (typeof send !== 'function') throw new Error('Recovery delivery unavailable');
    if (typeof email !== 'string' || email.length > 254 || !emailAddress.test(email.trim())
      || (testRecipient && email.trim().toLowerCase() !== testRecipient.toLowerCase())) return 'ineligible';
    const token = randomBytes(32).toString('base64url');
    const hash = digest(token);
    const { rows: [record] } = await pool.query(
      'SELECT * FROM public.fitpod_customer_recovery_issue($1,$2,$3,$4,$5,$6)',
      [email.trim(), target ?? null, actor ?? null, version ?? null, reason ?? null, hash]);
    if (!record || !['ineligible', 'stale', 'cooldown', 'issued'].includes(record.outcome)) {
      throw new Error('Invalid recovery result');
    }
    if (record.outcome !== 'issued') return record.outcome;
    try {
      if (typeof record.recipient !== 'string' || record.recipient.toLowerCase() !== email.trim().toLowerCase()) {
        throw new Error('Recovery recipient changed');
      }
      await send(record.recipient, token);
      return 'accepted';
    } catch {
      await pool.query('SELECT public.fitpod_customer_recovery_discard($1)', [hash]);
      throw new Error('Reset delivery unavailable');
    }
  }

  return {
    available,
    async request(email, customerId) {
      const result = await issue(email, customerId);
      return result === 'ineligible' ? undefined : result;
    },
    async requestByAdmin(actor, account, input) {
      if (actor?.role !== 'SUPER_ADMIN') throw new Error('Super Admin required');
      return issue(account.email, account.id, actor.id, input.version, input.reason);
    },
    async reset({ token, password, confirmPassword }) {
      if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token) || typeof password !== 'string'
        || password !== confirmPassword || password.length < 8 || Buffer.byteLength(password) > 72) return false;
      const hash = digest(token);
      const { rows: [check] } = await pool.query('SELECT public.fitpod_customer_recovery_valid($1) AS valid', [hash]);
      if (!check?.valid) return false;
      const verifier = await hashCredential(password);
      const { rows: [result] } = await pool.query('SELECT public.fitpod_customer_recovery_complete($1,$2) AS done', [hash, verifier]);
      return result?.done === true;
    },
  };
}

module.exports = { createScopedRecovery };
