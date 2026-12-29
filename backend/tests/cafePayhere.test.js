'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID, createHash } = require('node:crypto');
const gateway = require('../src/modules/payments/services/payhereService');

test('offline notification verification selects the approved web or mobile merchant context', t => {
  const values = {
    PAYHERE_MERCHANT_ID: randomUUID(),
    PAYHERE_WEB_MERCHANT_SECRET: randomUUID(),
    PAYHERE_MERCHANT_SECRET: randomUUID(),
  };
  const previous = Object.entries(values).map(([key]) => [key, process.env[key]]);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, values);
  const digest = data => createHash('md5').update(data).digest('hex').toUpperCase();
  for (const prefix of ['CW','CM','BK','WB','WT']) {
    const event = {
      merchant_id: values.PAYHERE_MERCHANT_ID, order_id: prefix + '-' + randomUUID().replaceAll('-',''),
      payhere_amount: '125.00', payhere_currency: 'LKR', status_code: '2',
    };
    const sign = secret => digest(Object.values(event).join('') + digest(secret));
    const web = prefix === 'CW' || prefix === 'WB';
    const signed = { ...event, md5sig: sign(web ? values.PAYHERE_WEB_MERCHANT_SECRET : values.PAYHERE_MERCHANT_SECRET) };
    assert.equal(gateway.verifyNotification(signed), true);
    assert.equal(gateway.verifyNotification({ ...signed, payhere_amount:'126.00' }), false);
    assert.equal(gateway.verifyNotification({ ...signed, status_code:'-1' }), false);
    assert.equal(gateway.verifyNotification({ ...signed, md5sig:sign(web ? values.PAYHERE_MERCHANT_SECRET : values.PAYHERE_WEB_MERCHANT_SECRET) }), false);
  }
});
