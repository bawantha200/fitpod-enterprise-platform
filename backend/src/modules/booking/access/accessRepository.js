'use strict';

const { requireProvider } = require('./smartLockProvider');
const { decryptPasscode } = require('./passcodeCrypto');

// The caller supplies a Booking transaction client for intent changes.
// Worker calls use a dedicated restricted pool, one autocommit statement per call.
async function scalar(db, statement, args = []) {
  const { rows } = await db.query(statement, args);
  return rows[0].value;
}
const enqueue = (tx, booking) => scalar(tx, 'SELECT fitpod_access.enqueue($1) AS value', [booking]);
const cancel = (tx, booking) => scalar(tx, 'SELECT fitpod_access.cancel($1) AS value', [booking]);
const claim = pool => scalar(pool, 'SELECT fitpod_access.claim() AS value');
const identity = job => [job.id, job.operationKey, job.lease];
const credential = (pool, job) => scalar(pool,
  'SELECT fitpod_access.credential($1,$2,$3) AS value', identity(job));
const finish = (pool, job, state) => scalar(pool,
  'SELECT fitpod_access.finish($1,$2,$3,$4) AS value', [...identity(job), state]);

const methods = Object.freeze({
  create: 'createTemporaryPasscode', check_create: 'getProvisioningStatus',
  revoke: 'revokeTemporaryPasscode', check_revoke: 'getRevocationStatus',
});

// Single disposable test step only. No polling, application pool imports or live routing.
async function runMockStep(pool, provider) {
  if (process.env.NODE_ENV !== 'test' || process.env.FITPOD_ACCESS_MOCK_ENABLED !== 'true' ||
      requireProvider(provider).getCapabilities().source !== 'MOCK') throw Error('MOCK_DISABLED');
  const job = await claim(pool);
  if (!job) return null;
  if (job.review) return 'REVIEW_REQUIRED';
  const request = { booking: 'mock:' + job.booking, generation: job.generation, device: job.device, provision: job.id,
    operationKey: job.operationKey, start: job.start, end: job.end };
  if (job.task === 'create') {
    const encrypted = await credential(pool, job);
    if (!encrypted) return finish(pool, job, 'NOT_SENT');
    try { request.code = decryptPasscode(encrypted); }
    catch { return finish(pool, job, 'REJECTED'); }
    if (!request.code) return finish(pool, job, 'REJECTED');
  }
  let state = 'UNKNOWN';
  try {
    const reply = await provider[methods[job.task]](request);
    if (reply?.operationKey === job.operationKey &&
        ['PROVISIONING','PROVISIONED','REVOKING','REVOKED','UNKNOWN','NOT_SENT','REJECTED','EXPIRED'].includes(reply.state)) {
      state = reply.state;
    }
  } catch {
    // A transport exception is not proof of non-submission.
  }
  return finish(pool, job, state);
}

function recordMockEvent(pool, provision, booking, event) {
  if (event.source !== 'MOCK' || event.booking !== 'mock:' + booking) throw Error('INVALID_MOCK_EVENT');
  return scalar(pool, 'SELECT fitpod_access.mock_event($1,$2,$3,$4,$5) AS value',
    [provision, booking, event.eventId, event.granted, new Date(event.at)]);
}

module.exports = { enqueue, cancel, claim, credential, finish, runMockStep, recordMockEvent };
