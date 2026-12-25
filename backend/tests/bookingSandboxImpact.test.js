'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { applyDispositions, applySandboxPaymentDisposition } =
  require('../src/modules/booking/repositories/sandboxPaymentImpact');

const expired = { id: 'expired', status: 'EXPIRED', verifying: true };
const cleared = { booking_id: expired.id, cleared: true };

test('only matching expired verification evidence is removed', () => {
  const active = { id: 'active', status: 'PENDING', verifying: true };
  assert.deepEqual(applyDispositions([expired, active], [cleared]), [active]);
  assert.deepEqual(applyDispositions([expired], []), [expired]);
  const reused = { ...expired, status: 'PENDING' };
  assert.deepEqual(applyDispositions([reused], [cleared]), [reused]);
});

test('changed or missing evidence remains blocking after verification disappears', () => {
  const drift = [{ ...cleared, cleared: false }];
  assert.deepEqual(applyDispositions([expired], drift), [{ ...expired, until: null }]);
  assert.deepEqual(applyDispositions([], drift), [{ ...expired, until: null }]);
});

test('unapproved targets do not call the optional database function', async () => {
  let queries = 0;
  const client = { query: async () => {
    queries += 1;
    return { rows: [{ enabled: false }] };
  } };
  assert.deepEqual(await applySandboxPaymentDisposition(client, [expired]), [expired]);
  assert.equal(queries, 1);
});
