const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const walletRepository = require('../src/modules/payments/repositories/walletRepository');
const payhere = require('../src/modules/payments/services/payhereService');
const walletController = require('../src/modules/payments/controllers/walletController');

const md5Upper = (value) => crypto.createHash('md5').update(String(value)).digest('hex').toUpperCase();
const notification = (secret, orderId) => {
  const fields = {
    merchant_id: 'merchant-test',
    order_id: orderId,
    payhere_amount: '500.00',
    payhere_currency: 'LKR',
    status_code: '2',
  };
  return {
    ...fields,
    md5sig: md5Upper(`${fields.merchant_id}${fields.order_id}${fields.payhere_amount}${fields.payhere_currency}${fields.status_code}${md5Upper(secret)}`),
  };
};

test('web and mobile wallet top-ups select their own merchant secret and format LKR amounts', async (t) => {
  const originalGenerateHash = payhere.generateCheckoutHash;
  const hashInputs = [];
  t.mock.method(pool, 'query', async () => ({
    rows: [{ id: 'customer-user', name: 'FitPod Customer', email: 'customer@example.test', phone: '0770000000' }],
  }));
  t.mock.method(walletRepository, 'createTopup', async () => {});
  t.mock.method(payhere, 'getConfig', () => ({
    merchantId: 'merchant-test',
    merchantSecret: 'mobile-test-secret',
    webMerchantSecret: 'web-test-secret',
    sandbox: true,
    notifyUrl: 'https://notify.example/api/wallet/payhere/notify',
  }));
  t.mock.method(payhere, 'generateOrderId', (prefix) => `${prefix}-TEST-ORDER`);
  t.mock.method(payhere, 'generateCheckoutHash', (input) => {
    hashInputs.push(input);
    return originalGenerateHash(input);
  });

  for (const { platform, prefix, secret } of [
    { platform: 'web', prefix: 'WB', secret: 'web-test-secret' },
    { platform: undefined, prefix: 'WT', secret: 'mobile-test-secret' },
  ]) {
    let statusCode;
    let payload;
    const res = {
      status(code) { statusCode = code; return this; },
      json(value) { payload = value; return this; },
    };
    await walletController.createTopup({
      user: { id: 'customer-user' },
      body: { amount: 500, ...(platform && { platform }) },
    }, res, (error) => { throw error; });

    const checkout = payload.data;
    const hashInput = hashInputs.at(-1);
    assert.equal(statusCode, 201);
    assert.equal(checkout.orderId, `${prefix}-TEST-ORDER`);
    assert.equal(checkout.merchantId, 'merchant-test');
    assert.equal(checkout.notifyUrl, 'https://notify.example/api/wallet/payhere/notify');
    assert.equal(checkout.amount, '500.00');
    assert.equal(checkout.currency, 'LKR');
    assert.equal(checkout.sandbox, true);
    if (platform === 'web') assert.match(checkout.checkoutUrl, /sandbox\.payhere\.lk/);
    else assert.equal(checkout.checkoutUrl, undefined);
    assert.equal(hashInput.merchantSecret, secret);
    assert.equal(hashInput.amount, 500);
    assert.equal(hashInput.currency, 'LKR');
    assert.equal(checkout.hash, originalGenerateHash({
      ...hashInput,
      merchantSecret: secret,
    }));
  }
});

test('PayHere notifications verify web and mobile orders with the matching secret', (t) => {
  const previous = {
    PAYHERE_MERCHANT_ID: process.env.PAYHERE_MERCHANT_ID,
    PAYHERE_MERCHANT_SECRET: process.env.PAYHERE_MERCHANT_SECRET,
    PAYHERE_WEB_MERCHANT_SECRET: process.env.PAYHERE_WEB_MERCHANT_SECRET,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.PAYHERE_MERCHANT_ID = 'merchant-test';
  process.env.PAYHERE_MERCHANT_SECRET = 'mobile-test-secret';
  process.env.PAYHERE_WEB_MERCHANT_SECRET = 'web-test-secret';

  assert.equal(payhere.verifyNotification(notification('web-test-secret', 'WB-TEST-ORDER')), true);
  assert.equal(payhere.verifyNotification(notification('mobile-test-secret', 'WB-TEST-ORDER')), false);
  assert.equal(payhere.verifyNotification(notification('mobile-test-secret', 'WT-TEST-ORDER')), true);
  assert.equal(payhere.verifyNotification(notification('web-test-secret', 'WT-TEST-ORDER')), false);
});

test('configured PayHere notify URL is preferred and trailing slashes are normalized', (t) => {
  const previous = {
    PAYHERE_NOTIFY_URL: process.env.PAYHERE_NOTIFY_URL,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.PAYHERE_NOTIFY_URL = 'https://notify.example/api/wallet/payhere/notify/';
  process.env.PUBLIC_BASE_URL = 'https://ignored.example/';
  assert.equal(payhere.getConfig().notifyUrl, 'https://notify.example/api/wallet/payhere/notify');
  delete process.env.PAYHERE_NOTIFY_URL;
  assert.equal(payhere.getConfig().notifyUrl, 'https://ignored.example/api/wallet/payhere/notify');
});
