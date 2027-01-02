const { createHash, randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const bcrypt = require('bcryptjs');
const { validateEmail } = require('../../../shared/validation/commonValidators');
const { bodyWith, text, reject } = require('./staffManagementPolicy');
const { isUuid } = require('./sessionVerification');
const { administratorSetupFields } = require('./administratorPasswordPolicy');
const { createAdministratorSelfPassword } = require('./administratorSelfPassword');

const reasons = ['Staff onboarding', 'Operational coverage'];
const digest = (token, reset = false) => createHash('sha256')
  .update(reset ? 'fitpod:system-admin:reset:v1\0' : 'fitpod:system-admin:setup:v1\0').update(token).digest();
const setupResult = 'The setup link is invalid, expired, or no longer available.';
const lifecycleReasons = ['Access review', 'Employment change', 'Operator request'];
const resetReasons = ['Credential recovery', 'Suspected exposure'];
const approvalOperations = ['promote', 'demote', 'suspend', 'reactivate', 'reset', 'revoke-sessions'];

function recordVersion(value) {
  const version = text(value, 'record version', 20, 35);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(version) || !Number.isFinite(Date.parse(version))) {
    reject(400, 'Reload the administrator record before retrying.');
  }
  return version;
}

function lifecycleIntent(target, operation, body) {
  const profile = operation === 'profile';
  bodyWith(body, ['password', 'version', profile ? 'name' : 'reason']);
  const version = recordVersion(body.version);
  const intent = { operation, target, version };
  if (profile) return { ...intent, name: text(body.name, 'name', 2, 150) };
  if (!(operation === 'reset' ? resetReasons : lifecycleReasons).includes(body.reason)) reject(400, 'Select a reason.');
  return { ...intent, reason: body.reason };
}

async function createIntent(body) {
  bodyWith(body, ['name', 'email', 'employeeCode', 'reason', 'password']);
  const name = text(body.name, 'name', 2, 150);
  const email = text(body.email, 'email address', 3, 254).toLowerCase();
  const employeeCode = text(body.employeeCode, 'employee code', 2, 50).toUpperCase();
  const input = { body: { email } };
  if (!/^[\x21-\x7e]+$/.test(email) || !(await validateEmail('email', { strict: true }).run(input)).isEmpty()) {
    reject(400, 'Enter a valid email address.');
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(employeeCode)) reject(400, 'Enter a valid employee code.');
  if (!reasons.includes(body.reason)) reject(400, 'Select a reason.');
  return { operation: 'create', name, email, employeeCode, reason: body.reason };
}

function createAdministratorSetup({ pool, readPool, delivery, origin, lifecycle = false, approvals = false }) {
  const setupEnabled = delivery?.verified === true && typeof delivery.sendSetup === 'function';
  const resetEnabled = lifecycle === true && delivery?.verified === true && typeof delivery.sendReset === 'function';
  if (!pool || (!setupEnabled && lifecycle !== true)) return null;
  if (approvals === true && lifecycle !== true) throw new Error('Administrator approvals require lifecycle management');
  if (lifecycle === true && (!readPool || readPool === pool)) throw new Error('Administrator lifecycle requires separate authentication and write pools');
  const base = new URL(origin);
  if (base.origin !== origin || base.protocol !== 'https:') throw new Error('Invalid Administrator setup origin');
  let passwordOperations = 0;

  async function limitPasswordWork(work) {
    if (passwordOperations >= 4) reject(429, 'Try again shortly.');
    passwordOperations++;
    try { return await work(); } finally { passwordOperations--; }
  }

  function withProof(actor, session, intent, password, work) {
    if (!isUuid(actor) || !isUuid(session)) reject(403, 'A verified browser Admin session is required.');
    if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) reject(400, 'Enter your current password.');
    return limitPasswordWork(async () => {
      const { rows: [identity] } = lifecycle === true
        ? await readPool.query(`SELECT password_hash AS verifier FROM public.users
          WHERE id=$1 AND user_type='STAFF' AND account_status='ACTIVE' AND deleted_at IS NULL`, [actor])
        : await pool.query('SELECT verifier FROM public.fitpod_admin_setup_actor($1,$2)', [actor, session]);
      if (!identity || !await bcrypt.compare(password, identity.verifier)) reject(403, 'Current password verification failed.');
      const { rows: [{ proof }] } = await pool.query('SELECT public.fitpod_admin_setup_authorize($1,$2,$3,$4) AS proof',
        [actor, session, identity.verifier, intent]);
      if (!proof) reject(403, 'Fresh password verification is required.');
      return work(proof);
    });
  }

  async function sendChallenge(challenge, token, reset = false) {
    let outcome = 'unknown';
    const signal = AbortSignal.timeout(8000);
    const timer = new AbortController();
    try {
      const receipt = await Promise.race([
        reset ? delivery.sendReset({ to: challenge.address, issuanceId: challenge.issuance,
          resetUrl: origin + '/admin/reset-credential#' + token, expiresInSeconds: 900, signal })
          : delivery.sendSetup({ to: challenge.address, issuanceId: challenge.issuance,
            setupUrl: origin + '/admin/setup#' + token, expiresInSeconds: 86400, signal }),
        delay(8000, 'unknown', { signal: timer.signal, ref: false }),
      ]);
      if (receipt === 'accepted' || receipt === 'failed') outcome = receipt;
    } catch { /* A provider timeout can follow acceptance. Keep the persisted outcome unknown. */ }
    finally { timer.abort(); }
    if (outcome !== 'unknown') {
      try {
        const statement = reset ? 'SELECT public.fitpod_admin_reset_delivery($1,$2) AS updated'
          : 'SELECT public.fitpod_admin_setup_delivery($1,$2) AS updated';
        const { rows: [{ updated }] } = await pool.query(statement,
          [challenge.issuance, outcome]);
        if (!updated) outcome = 'unknown';
      } catch { outcome = 'unknown'; }
    }
    return outcome;
  }

  async function issue(actor, session, intent, password) {
    if (!setupEnabled) reject(503, 'Administrator setup delivery is unavailable.');
    const token = randomBytes(32).toString('base64url');
    const challenge = await withProof(actor, session, intent, password, async proof => {
      const { rows: [row] } = await pool.query('SELECT * FROM public.fitpod_admin_setup_issue($1,$2,$3,$4,$5)',
        [actor, session, proof, intent, digest(token)]);
      if (!row) reject(409, 'Setup is unavailable or already in progress.');
      return row;
    });
    return { id: challenge.account_id, status: 'PENDING', delivery: await sendChallenge(challenge, token) };
  }

  async function approvalChange(actor, sid, intent, password) {
    const reset = intent.operation === 'reset' && ['request','approve'].includes(intent.intent);
    if (reset && !resetEnabled) reject(503, 'Verified administrator reset delivery is unavailable.');
    const token = reset && intent.intent === 'approve' ? randomBytes(32).toString('base64url') : null;
    const result = await withProof(actor, sid, intent, password, async proof => {
      const { rows: [row] } = await pool.query('SELECT * FROM public.fitpod_admin_approval_change($1,$2,$3,$4,$5)',
        [actor,sid,proof,intent,token ? digest(token,true) : null]);
      return row;
    });
    return { id: result.request_id, state: result.state,
      ...(result.issuance && { delivery: await sendChallenge(result, token, true) }) };
  }

  return {
    origin,
    setupEnabled,
    lifecycle: lifecycle === true,
    approvals: approvals === true,
    resetEnabled,
    selfPassword: lifecycle === true ? createAdministratorSelfPassword({ pool, readPool, limitPasswordWork }) : null,
    create: async (actor, sid, body) => issue(actor, sid, await createIntent(body), body.password),
    reissue(actor, sid, target, body) {
      bodyWith(body, ['password']);
      return issue(actor, sid, { operation: 'reissue', target, reason: 'Setup link replacement' }, body.password);
    },
    async status(target) {
      const { rows: [state] } = await pool.query('SELECT * FROM public.fitpod_admin_setup_status($1)', [target]);
      return state ?? null;
    },
    async mutate(actor, sid, target, operation, body) {
      if (lifecycle !== true) reject(503, 'Administrator lifecycle management is unavailable.');
      if (actor === target) reject(403, 'You cannot change your own administrator account here.');
      const reset = operation === 'reset';
      if (reset && !resetEnabled) reject(503, 'Verified administrator reset delivery is unavailable.');
      const intent = lifecycleIntent(target, operation, body);
      const token = reset ? randomBytes(32).toString('base64url') : null;
      const result = await withProof(actor, sid, intent, body.password, async proof => {
        const { rows: [row] } = await pool.query('SELECT * FROM public.fitpod_admin_lifecycle_apply($1,$2,$3,$4,$5)',
          [actor, sid, proof, intent, reset ? digest(token, true) : null]);
        return row;
      });
      if (reset) return { id: target, status: 'PENDING', delivery: await sendChallenge(result, token, true) };
      return result.revoked_count === null ? { id: target } : { id: target, revokedCount: result.revoked_count };
    },
    requestApproval(actor, sid, body) {
      if (approvals !== true) reject(503, 'Administrator approvals are unavailable.');
      bodyWith(body, ['id','operation','target','version','reason','password']);
      const { id, operation, target, reason, password } = body;
      if (!isUuid(id) || !isUuid(target) || !approvalOperations.includes(operation)
        || !(operation === 'reset' ? resetReasons : lifecycleReasons).includes(reason)) reject(400, 'Invalid approval request.');
      return approvalChange(actor,sid,{ intent:'request', id,operation,target,version:recordVersion(body.version),reason },password);
    },
    async decideApproval(actor, sid, id, decision, body) {
      if (approvals !== true) reject(503, 'Administrator approvals are unavailable.');
      bodyWith(body, ['password']);
      if (!['approve','reject','cancel'].includes(decision)) reject(400, 'Invalid approval decision.');
      const { rows:[record] } = await readPool.query(`SELECT target_id AS target,operation,reason,
        to_char(target_version AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS version
        FROM public.fitpod_admin_approval_read WHERE id=$1`,[id]);
      if (!record) reject(404, 'Approval request unavailable.');
      return approvalChange(actor,sid,{ intent:decision,id,...record },body.password);
    },
    async complete(body, reset = false) {
      if (reset ? !resetEnabled : !setupEnabled) reject(503, 'Administrator credential delivery is unavailable.');
      const { code, password } = administratorSetupFields(body);
      const complete = await limitPasswordWork(async () => {
        const verifier = await bcrypt.hash(password, 10);
        const statement = reset ? 'SELECT public.fitpod_admin_reset_complete($1,$2) AS activated'
          : 'SELECT public.fitpod_admin_setup_complete($1,$2) AS activated';
        const { rows: [{ activated }] } = await pool.query(statement, [digest(code, reset), verifier]);
        return activated;
      });
      if (!complete) reject(400, reset ? 'The reset link is invalid, expired, or no longer available.' : setupResult);
    },
  };
}
module.exports = { createAdministratorSetup };
