'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { validate, roles } = require('../scripts/refund-sandbox.cjs');

function fixture(host = 'ep-synthetic-example.c-2.ap-southeast-1.aws.neon.tech') {
  const data = { branch:'br-synthetic-only', host, PAYHERE_APP_ID:randomUUID(), PAYHERE_APP_SECRET:randomUUID() };
  for (const [key,role] of Object.entries(roles)) {
    data[key] = 'postgresql://' + role + ':' + randomUUID() + '%2F%2B@' + host +
      '/fitpod_db?sslmode=verify-full&channel_binding=require';
  }
  return data;
}

test('sandbox profile requires four exact identities on one direct endpoint with verified TLS', () => {
  const data = fixture();
  validate(data);
  for (const key of Object.keys(roles)) {
    for (const value of [undefined, data[key].replace(roles[key],'owner'),
      data[key].replace('verify-full','require'),data[key].replace('channel_binding=require','other=require'),
      data[key].replace('ep-synthetic','ep-other'),data[key].replace('%2F','%0A')]) {
      assert.throws(() => validate({...data,[key]:value}));
    }
  }
  assert.throws(() => validate({...data,PAYHERE_APP_SECRET:''}));
  assert.throws(() => validate(fixture('ep-test-pooler.region.aws.neon.tech')));
  assert.throws(() => validate(fixture('ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech')));
});

test('worker preflight rejects Primary and unknown switches before any connection, without printing secrets', () => {
  const data = {...fixture(),branch:'br-green-sunset-ao1gag58'};
  assert.throws(() => validate(data));
  for (const arg of ['--check-sandbox','--unknown']) {
    const r = spawnSync(process.execPath,[require.resolve('../scripts/reconcile-cafe-card-refund.cjs'),arg],
      {input:JSON.stringify(data),encoding:'utf8',env:{SystemRoot:process.env.SystemRoot || ''}});
    assert.equal(r.status,1);
    assert.ok(!r.stdout && r.stderr.trim() === 'Cafe sandbox refund check could not finish. Review the queue before further action.');
  }
});
